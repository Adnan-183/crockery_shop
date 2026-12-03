import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InventoryMovementType, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import {
  AdjustInventoryDto,
  GetInventoryQueryDto,
  GetMovementsQueryDto,
} from './dto';

/** At or below this many available units (and above zero) a variant counts as low stock. */
export const LOW_STOCK_THRESHOLD = 3;

/**
 * Quantity semantics
 * ------------------
 * quantity          physical / on-hand stock
 * reservedQuantity  stock reserved for pending checkouts (not used yet — kept
 *                   at 0 until a safe reservation lifecycle exists)
 * available         quantity - reservedQuantity  (always computed, never stored)
 *
 * Movement semantics
 * ------------------
 * InventoryMovement.quantity is a SIGNED DELTA (SALE = -2, RESTOCK = +10),
 * with previousQuantity / newQuantity recording the on-hand quantity before
 * and after, so newQuantity === previousQuantity + quantity always holds.
 *
 * Legacy ProductVariant.stock is kept equal to Inventory.quantity inside the
 * same transaction as every mutation, until it is removed in a later phase.
 */

export interface ApplyMovementParams {
  storeId: string;
  productVariantId: string;
  /** Signed delta: negative removes stock, positive adds it. Never zero. */
  delta: number;
  type: InventoryMovementType;
  referenceType?: string;
  referenceId?: string;
  /** Unique across all movements; a duplicate makes the caller's transaction fail. */
  idempotencyKey?: string;
  reason?: string;
  createdById?: string;
}

export interface StockChangeParams {
  storeId: string;
  productVariantId: string;
  /** Positive magnitude of the change. */
  quantity: number;
  type?: InventoryMovementType;
  referenceType?: string;
  referenceId?: string;
  /** Unique across all movements; a duplicate makes the caller's transaction fail. */
  idempotencyKey?: string;
  reason?: string;
  createdById?: string;
}

@Injectable()
export class InventoryService {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------------
  // Transaction-composable primitives (used by Order/Product services with
  // their own transaction client, so stock changes stay in the caller's
  // all-or-nothing unit of work).
  // ---------------------------------------------------------------------

  async applyMovement(tx: Prisma.TransactionClient, params: ApplyMovementParams) {
    if (!Number.isInteger(params.delta) || params.delta === 0) {
      throw new BadRequestException('Movement quantity must be a non-zero integer');
    }

    const inventory = await tx.inventory.findFirst({
      where: { productVariantId: params.productVariantId, storeId: params.storeId },
    });

    if (!inventory) {
      throw new NotFoundException('Inventory not found for this variant');
    }

    const previousQuantity = inventory.quantity;
    let newQuantity: number;

    if (params.delta < 0) {
      const decreaseBy = -params.delta;

      // Single atomic conditional UPDATE: the availability check and the
      // write happen in one statement, so two concurrent decrements can
      // never both succeed against the same remaining stock.
      const affectedRows = await tx.$executeRaw`
        UPDATE "inventory"
        SET "quantity" = "quantity" - ${decreaseBy}, "updatedAt" = NOW()
        WHERE "id" = ${inventory.id}
          AND "quantity" - "reservedQuantity" >= ${decreaseBy}
      `;

      if (affectedRows === 0) {
        throw new BadRequestException('Insufficient available stock for this variant');
      }

      newQuantity = previousQuantity - decreaseBy;
    } else {
      await tx.inventory.update({
        where: { id: inventory.id },
        data: { quantity: { increment: params.delta } },
      });

      newQuantity = previousQuantity + params.delta;
    }

    await tx.inventoryMovement.create({
      data: {
        storeId: params.storeId,
        inventoryId: inventory.id,
        type: params.type,
        quantity: params.delta,
        previousQuantity,
        newQuantity,
        referenceType: params.referenceType,
        referenceId: params.referenceId,
        idempotencyKey: params.idempotencyKey,
        reason: params.reason,
        createdById: params.createdById,
      },
    });

    await tx.productVariant.update({
      where: { id: params.productVariantId },
      data: { stock: newQuantity },
    });

    return { inventoryId: inventory.id, previousQuantity, newQuantity };
  }

  decreaseStock(tx: Prisma.TransactionClient, params: StockChangeParams) {
    this.assertPositiveQuantity(params.quantity);
    return this.applyMovement(tx, {
      ...params,
      delta: -params.quantity,
      type: params.type ?? InventoryMovementType.SALE,
    });
  }

  increaseStock(tx: Prisma.TransactionClient, params: StockChangeParams) {
    this.assertPositiveQuantity(params.quantity);
    return this.applyMovement(tx, {
      ...params,
      delta: params.quantity,
      type: params.type ?? InventoryMovementType.RESTOCK,
    });
  }

  /**
   * Creates the Inventory row (and its INITIAL movement) for a brand-new
   * ProductVariant. An INITIAL movement is always recorded, even when the
   * starting quantity is 0, so every Inventory has exactly one INITIAL row.
   */
  async createInitialInventory(
    tx: Prisma.TransactionClient,
    params: { storeId: string; productVariantId: string; initialQuantity: number },
  ) {
    if (!Number.isInteger(params.initialQuantity) || params.initialQuantity < 0) {
      throw new BadRequestException('Initial stock must be a non-negative integer');
    }

    const inventory = await tx.inventory.create({
      data: {
        storeId: params.storeId,
        productVariantId: params.productVariantId,
        quantity: params.initialQuantity,
        reservedQuantity: 0,
      },
    });

    await tx.inventoryMovement.create({
      data: {
        storeId: params.storeId,
        inventoryId: inventory.id,
        type: InventoryMovementType.INITIAL,
        quantity: params.initialQuantity,
        previousQuantity: 0,
        newQuantity: params.initialQuantity,
        referenceType: 'PRODUCT_VARIANT',
        referenceId: params.productVariantId,
        reason: 'Initial stock on variant creation',
      },
    });

    return inventory;
  }

  /**
   * Read-only availability check used by Cart. Cart is not tenant-scoped yet
   * so this deliberately keys on variant id only.
   */
  async getAvailableQuantity(
    tx: Prisma.TransactionClient,
    productVariantId: string,
  ): Promise<number> {
    const inventory = await tx.inventory.findUnique({ where: { productVariantId } });

    if (!inventory) {
      throw new NotFoundException('Inventory not found for this variant');
    }

    return inventory.quantity - inventory.reservedQuantity;
  }

  // ---------------------------------------------------------------------
  // Store-scoped admin operations
  // ---------------------------------------------------------------------

  /**
   * The store's stock list, as the admin Inventory screen expects: one row per
   * variant of a live (not deleted) product, ordered by product then variant,
   * searchable by product name, variant name or SKU, filterable by availability
   * (`low` / `out`), with store-wide `summary` counts for the filter tabs.
   * A store's variants are few enough to load once and filter in memory, which
   * keeps the available-quantity rules and the counts in one place.
   */
  async findAll(storeId: string, query: GetInventoryQueryDto) {
    const { page = 1, limit = 10, search, stock } = query;

    const rows = await this.prisma.inventory.findMany({
      where: { storeId, productVariant: { product: { isDeleted: false } } },
      include: {
        productVariant: {
          select: {
            id: true,
            name: true,
            sku: true,
            productId: true,
            product: {
              select: {
                name: true,
                media: { select: { url: true }, orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }], take: 1 },
              },
            },
          },
        },
      },
    });

    const all = rows
      .map((row) => {
        const { product, ...variant } = row.productVariant;
        return {
          ...this.formatInventory(row),
          productVariant: variant,
          product: { id: variant.productId, name: product.name, imageUrl: product.media[0]?.url ?? null },
        };
      })
      .sort(
        (a, b) =>
          a.product.name.localeCompare(b.product.name) ||
          a.productVariant.name.localeCompare(b.productVariant.name),
      );

    const isOut = (r: { availableQuantity: number }) => r.availableQuantity <= 0;
    const isLow = (r: { availableQuantity: number }) =>
      r.availableQuantity > 0 && r.availableQuantity <= LOW_STOCK_THRESHOLD;
    const term = search?.toLowerCase();
    const matches = all.filter(
      (r) =>
        (!term ||
          [r.product.name, r.productVariant.name, r.productVariant.sku].some((v) => v.toLowerCase().includes(term))) &&
        (stock === 'out' ? isOut(r) : stock === 'low' ? isLow(r) : true),
    );

    const total = matches.length;
    return {
      message: 'Inventory retrieved successfully',
      data: matches.slice((page - 1) * limit, page * limit),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
        summary: {
          all: all.length,
          outOfStock: all.filter(isOut).length,
          lowStock: all.filter(isLow).length,
          lowStockThreshold: LOW_STOCK_THRESHOLD,
        },
      },
    };
  }

  async findOne(storeId: string, variantId: string) {
    const inventory = await this.findStoreInventoryOrThrow(storeId, variantId);

    return { message: 'Inventory retrieved successfully', data: this.formatInventory(inventory) };
  }

  async listMovements(storeId: string, variantId: string, query: GetMovementsQueryDto) {
    const inventory = await this.findStoreInventoryOrThrow(storeId, variantId);

    const { page = 1, limit = 10, type } = query;
    const skip = (page - 1) * limit;

    const where: any = { storeId, inventoryId: inventory.id };
    if (type) where.type = type;

    const [movements, total] = await Promise.all([
      this.prisma.inventoryMovement.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.inventoryMovement.count({ where }),
    ]);

    return {
      message: 'Inventory movements retrieved successfully',
      data: movements,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async adjust(
    storeId: string,
    variantId: string,
    dto: AdjustInventoryDto,
    createdById?: string,
  ) {
    await this.findStoreInventoryOrThrow(storeId, variantId);

    const result = await this.prisma.$transaction((tx) =>
      this.applyMovement(tx, {
        storeId,
        productVariantId: variantId,
        delta: dto.quantity,
        type: InventoryMovementType.ADJUSTMENT,
        referenceType: 'MANUAL_ADJUSTMENT',
        reason: dto.reason,
        createdById,
      }),
    );

    return {
      message: 'Inventory adjusted successfully',
      data: {
        productVariantId: variantId,
        previousQuantity: result.previousQuantity,
        newQuantity: result.newQuantity,
        delta: dto.quantity,
      },
    };
  }

  // ---------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------

  private async findStoreInventoryOrThrow(storeId: string, variantId: string) {
    const inventory = await this.prisma.inventory.findFirst({
      where: { productVariantId: variantId, storeId },
      include: {
        productVariant: { select: { id: true, name: true, sku: true, productId: true } },
      },
    });

    if (!inventory) {
      throw new NotFoundException('Inventory not found');
    }

    return inventory;
  }

  private formatInventory(inventory: {
    id: string;
    productVariantId: string;
    quantity: number;
    reservedQuantity: number;
    updatedAt: Date;
    productVariant?: { id: string; name: string; sku: string; productId: string };
  }) {
    return {
      id: inventory.id,
      productVariantId: inventory.productVariantId,
      quantity: inventory.quantity,
      reservedQuantity: inventory.reservedQuantity,
      availableQuantity: inventory.quantity - inventory.reservedQuantity,
      updatedAt: inventory.updatedAt,
      productVariant: inventory.productVariant,
    };
  }

  private assertPositiveQuantity(quantity: number) {
    if (!Number.isInteger(quantity) || quantity <= 0) {
      throw new BadRequestException('Quantity must be a positive integer');
    }
  }
}
