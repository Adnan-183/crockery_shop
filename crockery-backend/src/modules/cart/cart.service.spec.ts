import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import { CartService } from './cart.service';
import { InventoryService } from '../inventory/inventory.service';

const STORE = {
  id: 'store-a',
  slug: 'store-a',
  isActive: true,
  settings: { currency: 'PKR' },
};

const VARIANT = {
  id: 'variant-a',
  storeId: STORE.id,
  name: 'Blue / M',
  sku: 'BLUE-M',
  size: 'M',
  color: 'Blue',
  price: '100',
  discount: '10',
  inventory: { quantity: 5, reservedQuantity: 1 },
  product: {
    id: 'product-a',
    storeId: STORE.id,
    name: 'Polo',
    slug: 'polo',
    isDeleted: false,
    media: [
      { id: 'media-a', url: 'https://cdn.test/polo.jpg', altText: 'Polo' },
    ],
  },
  attributes: [
    {
      attributeValue: {
        value: 'Blue',
        attribute: { name: 'Color' },
      },
    },
  ],
};

function hash(raw: string) {
  return createHash('sha256').update(raw).digest('hex');
}

function cartResponse(quantity = 2) {
  return {
    id: 'cart-a',
    storeId: STORE.id,
    store: STORE,
    items: [
      {
        id: 'item-a',
        quantity,
        productVariant: VARIANT,
      },
    ],
  };
}

function makeService(options: { existingCart?: any; available?: number } = {}) {
  const available = options.available ?? 4;
  const variant = {
    ...VARIANT,
    inventory: { quantity: available, reservedQuantity: 0 },
  };
  const tx = {
    $executeRaw: jest.fn().mockResolvedValue(1),
    productVariant: {
      findFirst: jest.fn().mockResolvedValue(variant),
      findUnique: jest.fn().mockResolvedValue(variant),
    },
    inventory: {
      findUnique: jest
        .fn()
        .mockResolvedValue({ quantity: available, reservedQuantity: 0 }),
    },
    cart: {
      findFirst: jest.fn().mockResolvedValue(options.existingCart ?? null),
      create: jest.fn().mockImplementation(({ data }) =>
        Promise.resolve({
          id: 'cart-a',
          storeId: data.storeId,
          guestTokenHash: data.guestTokenHash,
        }),
      ),
      findUniqueOrThrow: jest.fn().mockResolvedValue(cartResponse()),
      update: jest.fn(),
      deleteMany: jest.fn(),
    },
    cartItem: {
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'item-a' }),
      findUnique: jest.fn().mockResolvedValue({
        id: 'item-a',
        quantity: 1,
        productVariantId: 'variant-a',
        cart: { userId: 'user-a' },
        productVariant: variant,
      }),
      update: jest.fn().mockResolvedValue({ id: 'item-a' }),
      deleteMany: jest.fn(),
      delete: jest.fn(),
    },
    inventoryMovement: {
      create: jest.fn(),
    },
  };
  const prisma = {
    $transaction: jest.fn((cb: any) => cb(tx)),
    cart: {
      findFirst: jest.fn().mockResolvedValue(options.existingCart ?? null),
      deleteMany: jest.fn(),
    },
    user: { create: jest.fn() },
    customer: { create: jest.fn() },
  };
  const storeService = {
    findActiveBySlug: jest.fn().mockResolvedValue(STORE),
  };
  const service = new CartService(
    prisma as any,
    new InventoryService(prisma as any),
    storeService as any,
  );

  return { service, prisma, tx };
}

describe('CartService - storefront guest cart', () => {
  it('GET without a cookie returns an empty cart and does not query cart rows', async () => {
    const { service, prisma } = makeService();

    const result = await service.getPublicCart('store-a', {});

    expect(result.response.data.items).toEqual([]);
    expect(result.response.data.itemCount).toBe(0);
    expect(prisma.cart.findFirst).not.toHaveBeenCalled();
  });

  it('first POST creates a store-scoped guest cart and returns only an HttpOnly cookie token', async () => {
    const { service, tx } = makeService();

    const result = await service.addPublicItem(
      'store-a',
      {},
      {
        productVariantId: 'variant-a',
        quantity: 2,
      },
    );

    expect(tx.cart.create).toHaveBeenCalledWith({
      data: {
        storeId: STORE.id,
        guestTokenHash: expect.any(String),
      },
    });
    const rawToken = result.setCookie?.value as string;
    const storedHash = tx.cart.create.mock.calls[0][0].data.guestTokenHash;
    expect(storedHash).toBe(hash(rawToken));
    expect(storedHash).not.toBe(rawToken);
    expect(result.setCookie?.options).toMatchObject({
      httpOnly: true,
      sameSite: 'lax',
      path: '/storefront/store-a',
    });
    expect(JSON.stringify(result.response)).not.toContain(rawToken);
    expect(JSON.stringify(result.response)).not.toContain(storedHash);
  });

  it('uses a store-specific cookie name and sets Secure in production', async () => {
    const originalNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    const { service } = makeService();

    const result = await service.addPublicItem(
      'store-a',
      {},
      {
        productVariantId: 'variant-a',
        quantity: 1,
      },
    );

    expect(result.setCookie?.name).toBe('guest_cart_storea');
    expect(result.setCookie?.options.secure).toBe(true);
    process.env.NODE_ENV = originalNodeEnv;
  });

  it('adds the same variant with one atomic database statement', async () => {
    const existingCart = {
      id: 'cart-a',
      storeId: STORE.id,
      guestTokenHash: hash('token-token-token-token-token-token'),
    };
    const { service, tx } = makeService({ existingCart });
    await service.addPublicItem(
      'store-a',
      { guest_cart_storea: 'token-token-token-token-token-token' },
      { productVariantId: 'variant-a', quantity: 3 },
    );

    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(tx.cartItem.create).not.toHaveBeenCalled();
  });

  it('rejects add quantity above Inventory availability and ignores legacy stock', async () => {
    const { service, tx } = makeService({ available: 2 });

    await expect(
      service.addPublicItem(
        'store-a',
        {},
        {
          productVariantId: 'variant-a',
          quantity: 3,
        },
      ),
    ).rejects.toThrow(
      new BadRequestException('Only 2 items available in stock'),
    );
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it('does not reserve inventory or create inventory movements when adding to cart', async () => {
    const { service, tx } = makeService();

    await service.addPublicItem(
      'store-a',
      {},
      {
        productVariantId: 'variant-a',
        quantity: 1,
      },
    );

    expect(tx.inventoryMovement.create).not.toHaveBeenCalled();
    expect(tx.inventory.findUnique).not.toHaveBeenCalled();
  });

  it('rejects an atomic increment that would exceed current availability', async () => {
    const existingCart = { id: 'cart-a', storeId: STORE.id };
    const { service, tx } = makeService({ existingCart, available: 5 });
    tx.$executeRaw.mockResolvedValueOnce(0);

    await expect(
      service.addPublicItem(
        'store-a',
        { guest_cart_storea: 'token-token-token-token-token-token' },
        { productVariantId: 'variant-a', quantity: 3 },
      ),
    ).rejects.toThrow('Only 5 items available in stock');
  });

  it('uses different browser-safe cookie names for different stores', () => {
    const { service } = makeService();

    expect(service.cookieNameForStore('store-a')).toBe('guest_cart_storea');
    expect(service.cookieNameForStore('store-b')).toBe('guest_cart_storeb');
    expect(service.cookieNameForStore('store-a')).toMatch(/^[A-Za-z0-9_]+$/);
  });

  it('does not resolve store A cookie while reading store B', async () => {
    const { service, prisma } = makeService();
    (service as any).storeService.findActiveBySlug.mockResolvedValue({
      ...STORE,
      id: 'store-b',
      slug: 'store-b',
    });

    const result = await service.getPublicCart('store-b', {
      guest_cart_storea: 'token-token-token-token-token-token',
    });

    expect(result.response.data.items).toEqual([]);
    expect(prisma.cart.findFirst).not.toHaveBeenCalled();
  });

  it('propagates inactive or unknown store rejection before cart access', async () => {
    const { service, prisma } = makeService();
    (service as any).storeService.findActiveBySlug.mockRejectedValue(
      new NotFoundException('Store not found'),
    );

    await expect(service.getPublicCart('inactive', {})).rejects.toThrow(
      'Store not found',
    );
    expect(prisma.cart.findFirst).not.toHaveBeenCalled();
  });

  it.each(['foreign variant', 'deleted product'])(
    'rejects a %s without revealing why it was unavailable',
    async () => {
      const { service, tx } = makeService();
      tx.productVariant.findFirst.mockResolvedValueOnce(null);

      await expect(
        service.addPublicItem(
          'store-a',
          {},
          {
            productVariantId: 'unavailable-variant',
            quantity: 1,
          },
        ),
      ).rejects.toThrow('Product variant not found');
    },
  );

  it('PATCH sets an absolute quantity and accepts exactly available stock', async () => {
    const existingCart = cartResponse(3);
    const { service, prisma, tx } = makeService({
      existingCart,
      available: 5,
    });
    prisma.cart.findFirst.mockResolvedValue(existingCart);
    tx.cartItem.findFirst.mockResolvedValue({
      id: 'item-a',
      cartId: 'cart-a',
      productVariant: {
        ...VARIANT,
        inventory: { quantity: 5, reservedQuantity: 0 },
      },
    });

    await service.updatePublicItem(
      'store-a',
      { guest_cart_storea: 'token-token-token-token-token-token' },
      'item-a',
      { quantity: 5 },
    );

    expect(tx.cartItem.update).toHaveBeenCalledWith({
      where: { id: 'item-a' },
      data: { quantity: 5 },
    });
  });

  it('PATCH rejects quantity above Inventory availability without capping', async () => {
    const existingCart = cartResponse(3);
    const { service, prisma, tx } = makeService({ existingCart });
    prisma.cart.findFirst.mockResolvedValue(existingCart);
    tx.cartItem.findFirst.mockResolvedValue({
      id: 'item-a',
      cartId: 'cart-a',
      productVariant: {
        ...VARIANT,
        inventory: { quantity: 5, reservedQuantity: 0 },
      },
    });

    await expect(
      service.updatePublicItem(
        'store-a',
        { guest_cart_storea: 'token-token-token-token-token-token' },
        'item-a',
        { quantity: 6 },
      ),
    ).rejects.toThrow('Only 5 items available in stock');
    expect(tx.cartItem.update).not.toHaveBeenCalled();
  });

  it('DELETE removes only an item owned by the resolved guest cart', async () => {
    const existingCart = cartResponse();
    const { service, prisma, tx } = makeService({ existingCart });
    prisma.cart.findFirst.mockResolvedValue(existingCart);
    tx.cartItem.deleteMany.mockResolvedValueOnce({ count: 1 });

    await service.removePublicItem(
      'store-a',
      { guest_cart_storea: 'token-token-token-token-token-token' },
      'item-a',
    );

    expect(tx.cartItem.deleteMany).toHaveBeenCalledWith({
      where: { id: 'item-a', cartId: 'cart-a' },
    });
  });

  it('does not reveal a cross-cart item during DELETE', async () => {
    const existingCart = cartResponse();
    const { service, prisma, tx } = makeService({ existingCart });
    prisma.cart.findFirst.mockResolvedValue(existingCart);
    tx.cartItem.deleteMany.mockResolvedValueOnce({ count: 0 });

    await expect(
      service.removePublicItem(
        'store-a',
        { guest_cart_storea: 'token-token-token-token-token-token' },
        'item-from-another-cart',
      ),
    ).rejects.toThrow('Cart item not found');
  });

  it('clear deletes only the current store/hash and clears that cookie', async () => {
    const { service, prisma } = makeService();
    const raw = 'token-token-token-token-token-token';

    const result = await service.clearPublicCart('store-a', {
      guest_cart_storea: raw,
      guest_cart_storeb: 'another-token-another-token-another',
    });

    expect(prisma.cart.deleteMany).toHaveBeenCalledWith({
      where: { storeId: STORE.id, guestTokenHash: hash(raw) },
    });
    expect(result.clearCookie.name).toBe('guest_cart_storea');
  });

  it.each([
    ['malformed', 'bad token!'],
    ['unknown valid-looking', 'unknown-token-unknown-token-unknown-token'],
  ])('GET with a %s token returns empty and clears it', async (_label, raw) => {
    const { service, prisma } = makeService();
    prisma.cart.findFirst.mockResolvedValue(null);

    const result = await service.getPublicCart('store-a', {
      guest_cart_storea: raw,
    });

    expect(result.response.data.items).toEqual([]);
    expect((result as { clearCookie?: { name: string } }).clearCookie?.name).toBe(
      'guest_cart_storea',
    );
  });

  it('stale token on POST creates a fresh cart and token', async () => {
    const { service } = makeService();

    const result = await service.addPublicItem(
      'store-a',
      { guest_cart_storea: 'stale-token-stale-token-stale-token' },
      { productVariantId: 'variant-a', quantity: 1 },
    );

    expect(result.setCookie?.name).toBe('guest_cart_storea');
    expect(result.setCookie?.value).not.toBe(
      'stale-token-stale-token-stale-token',
    );
  });

  it('formats prices with Decimal arithmetic and excludes unavailable lines', async () => {
    const preciseVariant = {
      ...VARIANT,
      price: new Prisma.Decimal('19.99'),
      discount: new Prisma.Decimal('12.5'),
      inventory: { quantity: 10, reservedQuantity: 0 },
    };
    const unavailableVariant = {
      ...VARIANT,
      id: 'variant-b',
      price: new Prisma.Decimal('0.10'),
      discount: new Prisma.Decimal('0'),
      inventory: { quantity: 1, reservedQuantity: 0 },
      product: { ...VARIANT.product, id: 'product-b', media: [] },
    };
    const cart = {
      id: 'cart-a',
      storeId: STORE.id,
      store: STORE,
      items: [
        { id: 'item-a', quantity: 3, productVariant: preciseVariant },
        { id: 'item-b', quantity: 2, productVariant: unavailableVariant },
      ],
    };
    const { service, prisma } = makeService({ existingCart: cart });
    prisma.cart.findFirst.mockResolvedValue(cart);

    const result = await service.getPublicCart('store-a', {
      guest_cart_storea: 'token-token-token-token-token-token',
    });

    expect(result.response.data.items[0].pricing).toEqual({
      baseUnitPrice: '19.99',
      discountPercent: '12.5',
      effectiveUnitPrice: '17.49125',
      lineTotal: '52.47375',
    });
    expect(result.response.data.items[1]).toMatchObject({
      isPurchasable: false,
      unavailableReason: 'INSUFFICIENT_STOCK',
      availableQuantity: 1,
      product: { image: null },
    });
    expect(result.response.data.subtotal).toBe('52.47375');
  });

  it('marks a deleted existing product unavailable and excludes its line', async () => {
    const cart = cartResponse();
    cart.items[0].productVariant = {
      ...VARIANT,
      product: { ...VARIANT.product, isDeleted: true },
    };
    const { service, prisma } = makeService({ existingCart: cart });
    prisma.cart.findFirst.mockResolvedValue(cart);

    const result = await service.getPublicCart('store-a', {
      guest_cart_storea: 'token-token-token-token-token-token',
    });

    expect(result.response.data.items[0]).toMatchObject({
      quantity: 2,
      isPurchasable: false,
      unavailableReason: 'PRODUCT_UNAVAILABLE',
    });
    expect(result.response.data.subtotal).toBe('0');
  });

  it('loads media, inventory, and attributes in the cart query without per-item reads', async () => {
    const cart = cartResponse();
    const { service, prisma } = makeService({ existingCart: cart });
    prisma.cart.findFirst.mockResolvedValue(cart);

    const result = await service.getPublicCart('store-a', {
      guest_cart_storea: 'token-token-token-token-token-token',
    });

    const include = prisma.cart.findFirst.mock.calls[0][0].include;
    expect(include.items.include.productVariant.include).toMatchObject({
      inventory: true,
    });
    expect(
      include.items.include.productVariant.include.product.include.media
        .orderBy,
    ).toEqual([
      { isPrimary: 'desc' },
      { sortOrder: 'asc' },
      { createdAt: 'asc' },
    ]);
    expect(result.response.data.items[0].variant.attributes).toEqual([
      { name: 'Color', value: 'Blue' },
    ]);
    expect(result.response.data.items[0].variant).toMatchObject({
      size: 'M',
      color: 'Blue',
    });
  });

  it('never creates a User or Customer for a guest cart', async () => {
    const { service, prisma } = makeService();

    await service.addPublicItem(
      'store-a',
      {},
      {
        productVariantId: 'variant-a',
        quantity: 1,
      },
    );

    expect(prisma.user.create).not.toHaveBeenCalled();
    expect(prisma.customer.create).not.toHaveBeenCalled();
  });
});

describe('CartService - retained legacy cart API', () => {
  it('retains authenticated add behavior using Inventory availability', async () => {
    const { service, tx } = makeService({ available: 4 });

    const result = await service.addToCart('user-a', {
      productVariantId: 'variant-a',
      quantity: 2,
    });

    expect(tx.cart.create).toHaveBeenCalledWith({
      data: { userId: 'user-a', storeId: STORE.id },
    });
    expect(tx.inventory.findUnique).toHaveBeenCalledWith({
      where: { productVariantId: 'variant-a' },
    });
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(result.message).toBe('Item added to cart successfully');
  });

  it('refuses to add another store variant to an existing legacy cart', async () => {
    const { service, tx } = makeService();
    tx.cart.findFirst.mockResolvedValue({
      id: 'legacy-cart',
      userId: 'user-a',
      storeId: 'store-b',
    });

    await expect(
      service.addToCart('user-a', {
        productVariantId: 'variant-a',
        quantity: 1,
      }),
    ).rejects.toThrow('This cart belongs to a different store');
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });
});
