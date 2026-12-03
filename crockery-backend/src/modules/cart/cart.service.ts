import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes, randomUUID } from 'crypto';
import { CookieOptions } from 'express';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { StoreService } from '../store/store.service';
import { AddItemToCart, MAX_CART_ITEM_QUANTITY } from './dto/add-to-cart.dto';
import {
  UpdateCartDto,
  UpdateStorefrontCartItemDto,
} from './dto/update-cart.dto';
import { InventoryService } from '../inventory/inventory.service';
import {
  guestCartCookieName,
  guestCartCookieOptions,
  hashGuestCartToken,
  isPlausibleGuestCartToken,
} from './guest-cart-cookie';

const GUEST_CART_TOKEN_BYTES = 32;
const MAX_TOKEN_CREATE_ATTEMPTS = 3;

const CART_ITEM_INCLUDE: Prisma.CartItemInclude = {
  productVariant: {
    include: {
      inventory: true,
      product: {
        include: {
          media: {
            orderBy: [
              { isPrimary: 'desc' },
              { sortOrder: 'asc' },
              { createdAt: 'asc' },
            ],
            take: 1,
          },
        },
      },
      attributes: {
        include: {
          attributeValue: {
            include: { attribute: true },
          },
        },
      },
    },
  },
};

const CART_INCLUDE: Prisma.CartInclude = {
  store: { include: { settings: true } },
  items: {
    orderBy: { createdAt: 'asc' },
    include: CART_ITEM_INCLUDE,
  },
};

type Tx = Prisma.TransactionClient;

@Injectable()
export class CartService {
  constructor(
    private prisma: PrismaService,
    private inventoryService: InventoryService,
    private storeService: StoreService,
  ) {}

  async getPublicCart(storeSlug: string, cookies: Record<string, string> = {}) {
    const store = await this.storeService.findActiveBySlug(storeSlug);
    const cookieName = this.cookieNameForStore(store.id);
    const rawToken = cookies[cookieName];
    const empty = this.emptyPublicCart(store);

    if (!this.isPlausibleToken(rawToken)) {
      return {
        response: { message: 'Cart retrieved successfully', data: empty },
        ...(rawToken
          ? { clearCookie: this.clearCookieInstruction(storeSlug, cookieName) }
          : {}),
      };
    }

    const cart = await this.findGuestCart(store.id, rawToken);
    if (!cart) {
      return {
        response: { message: 'Cart retrieved successfully', data: empty },
        clearCookie: this.clearCookieInstruction(storeSlug, cookieName),
      };
    }

    return {
      response: {
        message: 'Cart retrieved successfully',
        data: this.formatPublicCart(cart),
      },
    };
  }

  async addPublicItem(
    storeSlug: string,
    cookies: Record<string, string> = {},
    dto: AddItemToCart,
  ) {
    this.assertQuantity(dto.quantity);
    const store = await this.storeService.findActiveBySlug(storeSlug);
    const cookieName = this.cookieNameForStore(store.id);
    const rawToken = cookies[cookieName];

    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const variant = await this.findAddableVariantOrThrow(
          tx,
          store.id,
          dto.productVariantId,
        );
        const available = this.availableQuantity(variant.inventory);
        if (dto.quantity > available) {
          throw new BadRequestException(
            `Only ${available} items available in stock`,
          );
        }

        const existingCart = this.isPlausibleToken(rawToken)
          ? await this.findGuestCartTx(tx, store.id, rawToken)
          : null;

        const cartResolution = existingCart
          ? { cart: existingCart, rawGuestToken: undefined }
          : await this.createGuestCart(tx, store.id);

        await this.addOrIncrementItem(
          tx,
          cartResolution.cart.id,
          dto.productVariantId,
          dto.quantity,
          available,
        );

        const cart = await this.findCartForResponse(tx, cartResolution.cart.id);
        return { cart, rawGuestToken: cartResolution.rawGuestToken };
      });

      return {
        response: {
          message: 'Item added to cart successfully',
          data: this.formatPublicCart(result.cart),
        },
        ...(result.rawGuestToken
          ? {
              setCookie: {
                name: cookieName,
                value: result.rawGuestToken,
                options: this.cookieOptions(storeSlug),
              },
            }
          : {}),
      };
    } catch (error) {
      this.handleCartError(error, 'Failed to add item to cart');
    }
  }

  async updatePublicItem(
    storeSlug: string,
    cookies: Record<string, string> = {},
    itemId: string,
    dto: UpdateStorefrontCartItemDto,
  ) {
    this.assertQuantity(dto.quantity);
    const store = await this.storeService.findActiveBySlug(storeSlug);
    const cookieName = this.cookieNameForStore(store.id);
    const rawToken = cookies[cookieName];
    const cart = await this.requireGuestCart(store.id, rawToken);

    try {
      const updatedCart = await this.prisma.$transaction(async (tx) => {
        const cartItem = await tx.cartItem.findFirst({
          where: { id: itemId, cartId: cart.id },
          include: {
            productVariant: {
              include: { inventory: true, product: true },
            },
          },
        });

        if (
          !cartItem ||
          cartItem.productVariant.storeId !== store.id ||
          cartItem.productVariant.product.storeId !== store.id
        ) {
          throw new NotFoundException('Cart item not found');
        }

        const available = this.availableQuantity(
          cartItem.productVariant.inventory,
        );
        if (dto.quantity > available) {
          throw new BadRequestException(
            `Only ${available} items available in stock`,
          );
        }

        await tx.cartItem.update({
          where: { id: itemId },
          data: { quantity: dto.quantity },
        });

        return this.findCartForResponse(tx, cart.id);
      });

      return {
        response: {
          message: 'Cart item updated successfully',
          data: this.formatPublicCart(updatedCart),
        },
      };
    } catch (error) {
      this.handleCartError(error, 'Failed to update cart item');
    }
  }

  async removePublicItem(
    storeSlug: string,
    cookies: Record<string, string> = {},
    itemId: string,
  ) {
    const store = await this.storeService.findActiveBySlug(storeSlug);
    const cookieName = this.cookieNameForStore(store.id);
    const rawToken = cookies[cookieName];
    const cart = await this.requireGuestCart(store.id, rawToken);

    try {
      const updatedCart = await this.prisma.$transaction(async (tx) => {
        const deleted = await tx.cartItem.deleteMany({
          where: { id: itemId, cartId: cart.id },
        });

        if (deleted.count === 0) {
          throw new NotFoundException('Cart item not found');
        }

        return this.findCartForResponse(tx, cart.id);
      });

      return {
        response: {
          message: 'Cart item removed successfully',
          data: this.formatPublicCart(updatedCart),
        },
      };
    } catch (error) {
      this.handleCartError(error, 'Failed to remove cart item');
    }
  }

  async clearPublicCart(
    storeSlug: string,
    cookies: Record<string, string> = {},
  ) {
    const store = await this.storeService.findActiveBySlug(storeSlug);
    const cookieName = this.cookieNameForStore(store.id);
    const rawToken = cookies[cookieName];

    if (this.isPlausibleToken(rawToken)) {
      const guestTokenHash = this.hashGuestToken(rawToken);
      await this.prisma.cart.deleteMany({
        where: { storeId: store.id, guestTokenHash },
      });
    }

    return {
      response: {
        message: 'Cart cleared successfully',
        data: this.emptyPublicCart(store),
      },
      clearCookie: this.clearCookieInstruction(storeSlug, cookieName),
    };
  }

  // ---------------------------------------------------------------------
  // Legacy authenticated cart API. Kept temporarily for existing callers.
  // ---------------------------------------------------------------------

  async addToCart(userId: string, dto: AddItemToCart) {
    try {
      const quantity = this.assertQuantity(dto.quantity);

      const result = await this.prisma.$transaction(async (tx) => {
        const productVariant = await tx.productVariant.findUnique({
          where: { id: dto.productVariantId },
        });

        if (!productVariant) {
          throw new NotFoundException('Product variant not found');
        }

        let cart = await tx.cart.findFirst({ where: { userId } });
        if (!cart) {
          cart = await tx.cart.create({
            data: { userId, storeId: productVariant.storeId },
          });
        }

        if (cart.storeId && cart.storeId !== productVariant.storeId) {
          throw new BadRequestException(
            'This cart belongs to a different store',
          );
        }
        if (!cart.storeId) {
          await tx.cart.update({
            where: { id: cart.id },
            data: { storeId: productVariant.storeId },
          });
        }

        const available = await this.inventoryService.getAvailableQuantity(
          tx,
          dto.productVariantId,
        );

        await this.addOrIncrementItem(
          tx,
          cart.id,
          dto.productVariantId,
          quantity,
          available,
        );

        return this.findCartForResponse(tx, cart.id);
      });

      return {
        message: 'Item added to cart successfully',
        data: result,
      };
    } catch (error) {
      this.handleCartError(error, 'Failed to add item to cart');
    }
  }

  async findAll(userId: string) {
    try {
      const cart = await this.prisma.cart.findFirst({
        where: { userId },
        include: {
          items: {
            include: {
              productVariant: true,
            },
          },
        },
      });

      if (!cart) {
        throw new NotFoundException('Cart not found');
      }

      if (cart.items.length === 0) {
        return {
          message: 'Cart is empty',
          data: [],
        };
      } else {
        return {
          message: 'Cart retrieved successfully',
          data: cart,
        };
      }
    } catch (error) {
      this.handleCartError(error, 'Failed to retrieve cart');
    }
  }

  async update(userId: string, dto: UpdateCartDto) {
    try {
      const quantity = this.assertQuantity(dto.quantity);

      const result = await this.prisma.$transaction(async (tx) => {
        const cartItem = await tx.cartItem.findUnique({
          where: { id: dto.cartItemId },
          include: {
            cart: true,
            productVariant: true,
          },
        });

        if (!cartItem || cartItem.cart.userId !== userId) {
          throw new NotFoundException('Cart item not found');
        }

        const available = await this.inventoryService.getAvailableQuantity(
          tx,
          cartItem.productVariantId,
        );

        if (quantity > available) {
          throw new BadRequestException(
            `Only ${available} items available in stock`,
          );
        }

        const updatedCartItem = await tx.cartItem.update({
          where: { id: dto.cartItemId },
          data: {
            quantity,
          },
          include: {
            productVariant: true,
          },
        });

        return updatedCartItem;
      });

      return {
        message: 'Cart item updated successfully',
        data: result,
      };
    } catch (error) {
      this.handleCartError(error, 'Failed to update cart item');
    }
  }

  async remove(userId: string, cartId: string, productVariantId: string) {
    try {
      const cartItem = await this.prisma.cartItem.findFirst({
        where: {
          cartId: cartId,
          productVariantId: productVariantId,
        },
        include: {
          cart: true,
          productVariant: true,
        },
      });

      if (!cartItem || cartItem.cart.userId !== userId) {
        throw new NotFoundException('Cart item not found');
      }

      await this.prisma.cartItem.delete({
        where: {
          id: cartItem.id,
        },
      });

      return {
        message: 'Cart item removed successfully',
      };
    } catch (error) {
      this.handleCartError(error, 'Failed to remove cart item');
    }
  }

  private async findAddableVariantOrThrow(
    tx: Tx,
    storeId: string,
    productVariantId: string,
  ) {
    const variant = await tx.productVariant.findFirst({
      where: {
        id: productVariantId,
        storeId,
        product: { storeId, isDeleted: false },
      },
      include: { product: true, inventory: true },
    });

    if (!variant) {
      throw new NotFoundException('Product variant not found');
    }

    return variant;
  }

  private async addOrIncrementItem(
    tx: Tx,
    cartId: string,
    productVariantId: string,
    quantity: number,
    available: number,
  ) {
    if (quantity > available) {
      throw new BadRequestException(
        `Only ${available} items available in stock`,
      );
    }

    const affectedRows = await tx.$executeRaw`
      INSERT INTO "cart_item" (
        "id", "cartId", "productVariantId", "quantity", "createdAt", "updatedAt"
      )
      VALUES (
        ${randomUUID()}, ${cartId}, ${productVariantId}, ${quantity}, NOW(), NOW()
      )
      ON CONFLICT ("cartId", "productVariantId")
      DO UPDATE SET
        "quantity" = "cart_item"."quantity" + EXCLUDED."quantity",
        "updatedAt" = NOW()
      WHERE "cart_item"."quantity" + EXCLUDED."quantity" <= ${available}
    `;

    if (affectedRows !== 1) {
      throw new BadRequestException(
        `Only ${available} items available in stock`,
      );
    }
  }

  private async createGuestCart(tx: Tx, storeId: string) {
    for (let attempt = 0; attempt < MAX_TOKEN_CREATE_ATTEMPTS; attempt++) {
      const rawGuestToken = this.generateGuestToken();
      const guestTokenHash = this.hashGuestToken(rawGuestToken);
      try {
        const cart = await tx.cart.create({
          data: { storeId, guestTokenHash },
        });
        return { cart, rawGuestToken };
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          continue;
        }
        throw error;
      }
    }

    throw new ConflictException('Could not create a guest cart. Please retry.');
  }

  private async requireGuestCart(storeId: string, rawToken?: string) {
    if (!this.isPlausibleToken(rawToken)) {
      throw new NotFoundException('Cart not found');
    }

    const cart = await this.findGuestCart(storeId, rawToken);
    if (!cart) {
      throw new NotFoundException('Cart not found');
    }

    return cart;
  }

  private findGuestCart(storeId: string, rawToken: string) {
    return this.prisma.cart.findFirst({
      where: {
        storeId,
        guestTokenHash: this.hashGuestToken(rawToken),
      },
      include: CART_INCLUDE,
    });
  }

  private findGuestCartTx(tx: Tx, storeId: string, rawToken: string) {
    return tx.cart.findFirst({
      where: {
        storeId,
        guestTokenHash: this.hashGuestToken(rawToken),
      },
    });
  }

  private async findCartForResponse(tx: Tx, cartId: string) {
    return tx.cart.findUniqueOrThrow({
      where: { id: cartId },
      include: CART_INCLUDE,
    });
  }

  private generateGuestToken() {
    return randomBytes(GUEST_CART_TOKEN_BYTES).toString('base64url');
  }

  private hashGuestToken(rawToken: string) {
    return hashGuestCartToken(rawToken);
  }

  private isPlausibleToken(rawToken?: string): rawToken is string {
    return isPlausibleGuestCartToken(rawToken);
  }

  cookieNameForStore(storeId: string) {
    return guestCartCookieName(storeId);
  }

  cookieOptions(storeSlug: string): CookieOptions {
    return guestCartCookieOptions(storeSlug);
  }

  clearCookieInstruction(storeSlug: string, cookieName: string) {
    return { name: cookieName, options: this.cookieOptions(storeSlug) };
  }

  private assertQuantity(quantity: unknown): number {
    const parsedQuantity = Number(quantity);

    if (
      !Number.isInteger(parsedQuantity) ||
      parsedQuantity < 1 ||
      parsedQuantity > MAX_CART_ITEM_QUANTITY
    ) {
      throw new BadRequestException(
        `Quantity must be an integer between 1 and ${MAX_CART_ITEM_QUANTITY}`,
      );
    }

    return parsedQuantity;
  }

  private availableQuantity(
    inventory: { quantity: number; reservedQuantity: number } | null,
  ) {
    if (!inventory) {
      throw new NotFoundException('Inventory not found for this variant');
    }

    return inventory.quantity - inventory.reservedQuantity;
  }

  private emptyPublicCart(store: any) {
    return {
      store: {
        id: store.id,
        slug: store.slug,
        currency: store.settings?.currency ?? 'PKR',
      },
      items: [],
      itemCount: 0,
      subtotal: '0',
    };
  }

  private formatPublicCart(cart: any) {
    const store = cart.store ?? {};
    let itemCount = 0;
    let subtotal = new Prisma.Decimal(0);

    const items = (cart.items ?? []).map((item: any) => {
      itemCount += item.quantity;
      const variant = item.productVariant;
      const product = variant.product;
      const availableQuantity = variant.inventory
        ? variant.inventory.quantity - variant.inventory.reservedQuantity
        : 0;
      const baseUnitPrice = new Prisma.Decimal(variant.price);
      const discountPercent = new Prisma.Decimal(variant.discount ?? 0);
      const discountAmount = baseUnitPrice.mul(discountPercent).div(100);
      const effectiveUnitPrice = baseUnitPrice.minus(discountAmount);
      const lineTotal = effectiveUnitPrice.mul(item.quantity);
      const isPurchasable =
        !product.isDeleted &&
        variant.storeId === cart.storeId &&
        product.storeId === cart.storeId &&
        availableQuantity >= item.quantity;

      if (isPurchasable) {
        subtotal = subtotal.plus(lineTotal);
      }

      return {
        id: item.id,
        quantity: item.quantity,
        isPurchasable,
        unavailableReason: this.unavailableReason(
          product.isDeleted,
          availableQuantity,
          item.quantity,
        ),
        availableQuantity,
        variant: {
          id: variant.id,
          name: variant.name,
          sku: variant.sku,
          size: variant.size,
          color: variant.color,
          attributes: (variant.attributes ?? []).map((pva: any) => ({
            name: pva.attributeValue.attribute.name,
            value: pva.attributeValue.value,
          })),
        },
        product: {
          id: product.id,
          name: product.name,
          slug: product.slug,
          image: product.media?.[0]
            ? {
                id: product.media[0].id,
                url: product.media[0].url,
                altText: product.media[0].altText,
              }
            : null,
        },
        pricing: {
          baseUnitPrice: baseUnitPrice.toString(),
          discountPercent: discountPercent.toString(),
          effectiveUnitPrice: effectiveUnitPrice.toString(),
          lineTotal: lineTotal.toString(),
        },
      };
    });

    return {
      store: {
        id: store.id,
        slug: store.slug,
        currency: store.settings?.currency ?? 'PKR',
      },
      items,
      itemCount,
      subtotal: subtotal.toString(),
    };
  }

  private unavailableReason(
    productDeleted: boolean,
    availableQuantity: number,
    requestedQuantity: number,
  ) {
    if (productDeleted) return 'PRODUCT_UNAVAILABLE';
    if (availableQuantity < requestedQuantity) return 'INSUFFICIENT_STOCK';
    return null;
  }

  private handleCartError(error: unknown, fallbackMessage: string): never {
    if (error instanceof HttpException) {
      throw error;
    }

    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2003') {
        throw new NotFoundException('User or product variant not found');
      }
      if (error.code === 'P2002') {
        throw new ConflictException('Cart item already exists');
      }
    }

    throw new InternalServerErrorException(fallbackMessage);
  }
}
