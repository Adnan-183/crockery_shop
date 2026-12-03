import { InventoryMovementType, Prisma } from '@prisma/client';
import { InventoryService } from '../inventory/inventory.service';

type Tx = Prisma.TransactionClient;

export interface RestorableOrder {
  id: string;
  storeId: string | null;
  orderItems: Array<{
    id: string;
    productVariantId: string | null;
    quantity: number;
  }>;
}

export const cancellationIdempotencyKey = (orderItemId: string) =>
  `ORDER_ITEM_CANCELLATION:${orderItemId}`;

/**
 * Returns the OrderItems whose stock deduction cannot be proven from the
 * inventory ledger. Restoring those would create stock out of thin air.
 *
 * A deduction is proven by a SALE movement in the Order's Store, on the item's
 * own variant, for exactly -quantity, referencing either:
 *   - ORDER_ITEM / item.id  (guest checkout, Phase 10), or
 *   - ORDER / order.id      (legacy authenticated checkout after Phase 6).
 *
 * Orders created before the ledger existed have no SALE movements at all.
 */
export async function findUnprovenSaleItems(tx: Tx, order: RestorableOrder) {
  if (!order.storeId) return order.orderItems.map((item) => item.id);
  if (order.orderItems.length === 0) return [];

  const sales = await tx.inventoryMovement.findMany({
    where: {
      storeId: order.storeId,
      type: InventoryMovementType.SALE,
      OR: [
        {
          referenceType: 'ORDER_ITEM',
          referenceId: { in: order.orderItems.map((item) => item.id) },
        },
        { referenceType: 'ORDER', referenceId: order.id },
      ],
    },
    select: {
      referenceType: true,
      referenceId: true,
      quantity: true,
      inventory: { select: { productVariantId: true } },
    },
  });

  return order.orderItems
    .filter(
      (item) =>
        !item.productVariantId ||
        !sales.some(
          (sale) =>
            sale.inventory.productVariantId === item.productVariantId &&
            sale.quantity === -item.quantity &&
            (sale.referenceType === 'ORDER' || sale.referenceId === item.id),
        ),
    )
    .map((item) => item.id);
}

/**
 * Adds each item's quantity back and records one CANCELLATION movement per
 * item. The per-item idempotency key is unique in the database, so a second
 * restoration of the same item fails the caller's transaction instead of
 * adding stock twice.
 */
export async function restoreOrderInventory(
  tx: Tx,
  inventoryService: InventoryService,
  order: RestorableOrder,
  options: { itemIds?: string[]; reason: string; createdById?: string },
) {
  const items = options.itemIds
    ? order.orderItems.filter((item) => options.itemIds!.includes(item.id))
    : order.orderItems;

  for (const item of items) {
    await inventoryService.increaseStock(tx, {
      storeId: order.storeId!,
      productVariantId: item.productVariantId!,
      quantity: item.quantity,
      type: InventoryMovementType.CANCELLATION,
      referenceType: 'ORDER_ITEM',
      referenceId: item.id,
      idempotencyKey: cancellationIdempotencyKey(item.id),
      reason: options.reason,
      createdById: options.createdById,
    });
  }
}
