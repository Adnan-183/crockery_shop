import { readFileSync } from 'fs';
import { join } from 'path';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ProductService } from './product.service';
import { InventoryService } from '../inventory/inventory.service';

function p2002() {
  return new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'test',
  });
}

function makePrisma(overrides: any = {}) {
  const tx = {
    product: {
      create: jest.fn().mockResolvedValue({ id: 'product-1' }),
      findUnique: jest.fn().mockResolvedValue({ id: 'product-1', variants: [] }),
    },
    productVariant: {
      create: jest.fn().mockResolvedValue({ id: 'variant-1' }),
      update: jest.fn().mockResolvedValue({ id: 'variant-1' }),
      findUnique: jest.fn().mockResolvedValue({ id: 'variant-1', attributes: [] }),
    },
    productVariantAttribute: {
      createMany: jest.fn().mockResolvedValue({ count: 0 }),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    inventory: { create: jest.fn().mockResolvedValue({ id: 'inv-1' }) },
    inventoryMovement: { create: jest.fn().mockResolvedValue({}) },
  };

  return {
    category: { findFirst: jest.fn().mockResolvedValue({ id: 'cat-1', storeId: 'store-a' }) },
    attributeValue: {
      findMany: jest.fn().mockResolvedValue([]),
      ...overrides.attributeValue,
    },
    product: {
      create: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      findFirst: jest.fn(),
      update: jest.fn(),
      ...overrides.product,
    },
    productVariant: {
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
      ...overrides.productVariant,
    },
    $transaction: overrides.$transaction ?? jest.fn((cb: any) => cb(tx)),
    __tx: tx,
  };
}

const baseCreateDto: any = {
  title: 'iPhone 13',
  categoryId: 'cat-1',
  productVariants: [{ name: 'Red', price: 100, sku: 'IPH13-RED', size: 'M', stock: 5 }],
};

describe('ProductService - category ownership', () => {
  it('rejects a categoryId that belongs to a different store', async () => {
    const prisma = makePrisma();
    prisma.category.findFirst = jest.fn().mockResolvedValue(null);
    const service = new ProductService(prisma as any, {} as any, new InventoryService(prisma as any));

    await expect(service.create('store-a', baseCreateDto)).rejects.toThrow(NotFoundException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects updating a product to a categoryId from a different store', async () => {
    const prisma = makePrisma();
    prisma.product.findFirst = jest.fn().mockResolvedValue({ id: 'p1', storeId: 'store-a' });
    prisma.category.findFirst = jest.fn().mockResolvedValue(null);
    const service = new ProductService(prisma as any, {} as any, new InventoryService(prisma as any));

    await expect(
      service.update('store-a', 'p1', { categoryId: 'cat-in-store-b' }),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.product.update).not.toHaveBeenCalled();
  });
});

describe('ProductService - tenant isolation', () => {
  it('cannot GET a product belonging to another store', async () => {
    const prisma = makePrisma();
    prisma.product.findFirst = jest.fn().mockResolvedValue(null);
    const service = new ProductService(prisma as any, {} as any, new InventoryService(prisma as any));

    await expect(service.findOne('store-a', 'product-in-store-b')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('cannot UPDATE a product belonging to another store', async () => {
    const prisma = makePrisma();
    prisma.product.findFirst = jest.fn().mockResolvedValue(null);
    const service = new ProductService(prisma as any, {} as any, new InventoryService(prisma as any));

    await expect(
      service.update('store-a', 'product-in-store-b', { name: 'Hack' }),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.product.update).not.toHaveBeenCalled();
  });

  it('cannot DELETE a product belonging to another store', async () => {
    const prisma = makePrisma();
    prisma.product.findFirst = jest.fn().mockResolvedValue(null);
    const service = new ProductService(prisma as any, {} as any, new InventoryService(prisma as any));

    await expect(service.remove('store-a', 'product-in-store-b')).rejects.toThrow(
      NotFoundException,
    );
    expect(prisma.product.update).not.toHaveBeenCalled();
  });
});

describe('ProductService - slug uniqueness', () => {
  it('allows the same product slug in two different stores', async () => {
    const prisma = makePrisma();
    const service = new ProductService(prisma as any, {} as any, new InventoryService(prisma as any));

    await service.create('store-a', baseCreateDto);
    await service.create('store-b', baseCreateDto);

    expect(prisma.__tx.product.create).toHaveBeenNthCalledWith(1, {
      data: expect.objectContaining({ storeId: 'store-a', slug: 'iphone-13' }),
    });
    expect(prisma.__tx.product.create).toHaveBeenNthCalledWith(2, {
      data: expect.objectContaining({ storeId: 'store-b', slug: 'iphone-13' }),
    });
  });

  it('rejects a duplicate product slug inside the same store as a ConflictException', async () => {
    const prisma = makePrisma({ $transaction: jest.fn().mockRejectedValue(p2002()) });
    const service = new ProductService(prisma as any, {} as any, new InventoryService(prisma as any));

    await expect(service.create('store-a', baseCreateDto)).rejects.toThrow(ConflictException);
  });
});

describe('ProductService - variant tenancy', () => {
  it('always stamps a new variant with the resolved store id, never trusting the caller', async () => {
    const prisma = makePrisma();
    const service = new ProductService(prisma as any, {} as any, new InventoryService(prisma as any));

    await service.create('store-a', baseCreateDto);

    expect(prisma.__tx.productVariant.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ storeId: 'store-a', productId: 'product-1' }),
    });
  });

  it('allows the same SKU in two different stores', async () => {
    const prisma = makePrisma();
    prisma.product.findFirst = jest.fn().mockResolvedValue({ id: 'p1' });
    const service = new ProductService(prisma as any, {} as any, new InventoryService(prisma as any));

    await service.addVariant('store-a', 'p1', {
      name: 'V', price: 10, sku: 'SKU-1', size: 'M', stock: 1,
    } as any);
    await service.addVariant('store-b', 'p1', {
      name: 'V', price: 10, sku: 'SKU-1', size: 'M', stock: 1,
    } as any);

    expect(prisma.__tx.productVariant.create).toHaveBeenNthCalledWith(1, {
      data: expect.objectContaining({ storeId: 'store-a', sku: 'SKU-1' }),
    });
    expect(prisma.__tx.productVariant.create).toHaveBeenNthCalledWith(2, {
      data: expect.objectContaining({ storeId: 'store-b', sku: 'SKU-1' }),
    });
  });

  it('rejects a duplicate SKU inside the same store as a ConflictException', async () => {
    const prisma = makePrisma({ $transaction: jest.fn().mockRejectedValue(p2002()) });
    prisma.product.findFirst = jest.fn().mockResolvedValue({ id: 'p1' });
    const service = new ProductService(prisma as any, {} as any, new InventoryService(prisma as any));

    await expect(
      service.addVariant('store-a', 'p1', {
        name: 'V', price: 10, sku: 'SKU-1', size: 'M', stock: 1,
      } as any),
    ).rejects.toThrow(ConflictException);
  });

  it('cannot update a variant belonging to another store/product (checks both)', async () => {
    const prisma = makePrisma();
    prisma.product.findFirst = jest.fn().mockResolvedValue({ id: 'p1' });
    prisma.productVariant.findFirst = jest.fn().mockResolvedValue(null);
    const service = new ProductService(prisma as any, {} as any, new InventoryService(prisma as any));

    await expect(
      // stock is not an updatable field; the store check must fail first anyway.
      service.updateVariant('store-a', 'p1', 'variant-in-store-b', { stock: 5 } as any),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.productVariant.update).not.toHaveBeenCalled();
    expect(prisma.productVariant.findFirst).toHaveBeenCalledWith({
      where: { id: 'variant-in-store-b', productId: 'p1', storeId: 'store-a' },
    });
  });

  it('cannot delete a variant belonging to another store/product', async () => {
    const prisma = makePrisma();
    prisma.product.findFirst = jest.fn().mockResolvedValue({ id: 'p1' });
    prisma.productVariant.findFirst = jest.fn().mockResolvedValue(null);
    const service = new ProductService(prisma as any, {} as any, new InventoryService(prisma as any));

    await expect(
      service.removeVariant('store-a', 'p1', 'variant-in-store-b'),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.productVariant.delete).not.toHaveBeenCalled();
  });
});

describe('ProductService - public storefront', () => {
  it('cannot retrieve another store product by slug', async () => {
    const prisma = makePrisma();
    prisma.product.findFirst = jest.fn().mockResolvedValue(null);
    const storeService = {
      findActiveBySlug: jest.fn().mockResolvedValue({ id: 'store-a', slug: 'store-a' }),
    };
    const service = new ProductService(prisma as any, storeService as any, new InventoryService(prisma as any));

    await expect(
      service.findOnePublicBySlug('store-a', 'product-from-store-b'),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.product.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ storeId: 'store-a' }) }),
    );
  });

  it('rejects storefront requests for an inactive/unknown store without touching products', async () => {
    const prisma = makePrisma();
    const storeService = {
      findActiveBySlug: jest.fn().mockRejectedValue(new NotFoundException('Store not found')),
    };
    const service = new ProductService(prisma as any, storeService as any, new InventoryService(prisma as any));

    await expect(service.findAllPublic('inactive-store', {})).rejects.toThrow(
      NotFoundException,
    );
    expect(prisma.product.findMany).not.toHaveBeenCalled();
  });
});

function attrValue(id: string, attributeId: string, storeId = 'store-a') {
  return { id, attributeId, value: id, slug: id, attribute: { id: attributeId, storeId } };
}

describe('ProductService - variant attribute assignment', () => {
  it('allows a variant to receive Size=M + Color=Black (different attributes)', async () => {
    const prisma = makePrisma();
    prisma.product.findFirst = jest.fn().mockResolvedValue({ id: 'p1' });
    prisma.attributeValue.findMany = jest
      .fn()
      .mockResolvedValue([attrValue('size-m', 'attr-size'), attrValue('color-black', 'attr-color')]);
    const service = new ProductService(prisma as any, {} as any, new InventoryService(prisma as any));

    await service.addVariant('store-a', 'p1', {
      name: 'V', price: 10, sku: 'SKU-1', size: 'M', stock: 1,
      attributeValueIds: ['size-m', 'color-black'],
    } as any);

    expect(prisma.__tx.productVariantAttribute.createMany).toHaveBeenCalledWith({
      data: [
        { productVariantId: 'variant-1', attributeValueId: 'size-m' },
        { productVariantId: 'variant-1', attributeValueId: 'color-black' },
      ],
    });
  });

  it('rejects a variant receiving two values from the same attribute (Size=M + Size=L)', async () => {
    const prisma = makePrisma();
    prisma.product.findFirst = jest.fn().mockResolvedValue({ id: 'p1' });
    prisma.attributeValue.findMany = jest
      .fn()
      .mockResolvedValue([attrValue('size-m', 'attr-size'), attrValue('size-l', 'attr-size')]);
    const service = new ProductService(prisma as any, {} as any, new InventoryService(prisma as any));

    await expect(
      service.addVariant('store-a', 'p1', {
        name: 'V', price: 10, sku: 'SKU-1', size: 'M', stock: 1,
        attributeValueIds: ['size-m', 'size-l'],
      } as any),
    ).rejects.toThrow(ConflictException);
    expect(prisma.__tx.productVariant.create).not.toHaveBeenCalled();
  });

  it('rejects an AttributeValue that belongs to another store', async () => {
    const prisma = makePrisma();
    prisma.product.findFirst = jest.fn().mockResolvedValue({ id: 'p1' });
    prisma.attributeValue.findMany = jest
      .fn()
      .mockResolvedValue([attrValue('size-m-store-b', 'attr-size', 'store-b')]);
    const service = new ProductService(prisma as any, {} as any, new InventoryService(prisma as any));

    await expect(
      service.addVariant('store-a', 'p1', {
        name: 'V', price: 10, sku: 'SKU-1', size: 'M', stock: 1,
        attributeValueIds: ['size-m-store-b'],
      } as any),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.__tx.productVariant.create).not.toHaveBeenCalled();
  });

  it('creates the ProductVariant and its ProductVariantAttribute rows in one transaction', async () => {
    const prisma = makePrisma();
    prisma.product.findFirst = jest.fn().mockResolvedValue({ id: 'p1' });
    prisma.attributeValue.findMany = jest.fn().mockResolvedValue([attrValue('size-m', 'attr-size')]);
    const service = new ProductService(prisma as any, {} as any, new InventoryService(prisma as any));

    await service.addVariant('store-a', 'p1', {
      name: 'V', price: 10, sku: 'SKU-1', size: 'M', stock: 1,
      attributeValueIds: ['size-m'],
    } as any);

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.__tx.productVariant.create).toHaveBeenCalled();
    expect(prisma.__tx.productVariantAttribute.createMany).toHaveBeenCalled();
  });

  it('rejects a duplicate attribute combination for the same product', async () => {
    const prisma = makePrisma({
      productVariant: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'existing-variant', attributes: [{ attributeValueId: 'color-black' }, { attributeValueId: 'size-m' }] },
        ]),
      },
    });
    prisma.product.findFirst = jest.fn().mockResolvedValue({ id: 'p1' });
    prisma.attributeValue.findMany = jest
      .fn()
      .mockResolvedValue([attrValue('size-m', 'attr-size'), attrValue('color-black', 'attr-color')]);
    const service = new ProductService(prisma as any, {} as any, new InventoryService(prisma as any));

    await expect(
      service.addVariant('store-a', 'p1', {
        name: 'V', price: 10, sku: 'SKU-2', size: 'M', stock: 1,
        // Same combination in reverse order — must still be detected.
        attributeValueIds: ['color-black', 'size-m'],
      } as any),
    ).rejects.toThrow(ConflictException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('ProductService - variant attribute update semantics', () => {
  it('replaces the full assignment when attributeValueIds is supplied', async () => {
    const prisma = makePrisma();
    prisma.product.findFirst = jest.fn().mockResolvedValue({ id: 'p1' });
    prisma.productVariant.findFirst = jest.fn().mockResolvedValue({ id: 'v1' });
    prisma.attributeValue.findMany = jest.fn().mockResolvedValue([attrValue('color-white', 'attr-color')]);
    const service = new ProductService(prisma as any, {} as any, new InventoryService(prisma as any));

    await service.updateVariant('store-a', 'p1', 'v1', {
      attributeValueIds: ['color-white'],
    } as any);

    expect(prisma.__tx.productVariantAttribute.deleteMany).toHaveBeenCalledWith({
      where: { productVariantId: 'v1' },
    });
    expect(prisma.__tx.productVariantAttribute.createMany).toHaveBeenCalledWith({
      data: [{ productVariantId: 'v1', attributeValueId: 'color-white' }],
    });
  });

  it('preserves existing assignments when attributeValueIds is omitted', async () => {
    const prisma = makePrisma();
    prisma.product.findFirst = jest.fn().mockResolvedValue({ id: 'p1' });
    prisma.productVariant.findFirst = jest.fn().mockResolvedValue({ id: 'v1' });
    const service = new ProductService(prisma as any, {} as any, new InventoryService(prisma as any));

    await service.updateVariant('store-a', 'p1', 'v1', { stock: 5 } as any);

    expect(prisma.__tx.productVariantAttribute.deleteMany).not.toHaveBeenCalled();
    expect(prisma.__tx.productVariantAttribute.createMany).not.toHaveBeenCalled();
  });

  it('clears all assignments when attributeValueIds is explicitly []', async () => {
    const prisma = makePrisma();
    prisma.product.findFirst = jest.fn().mockResolvedValue({ id: 'p1' });
    prisma.productVariant.findFirst = jest.fn().mockResolvedValue({ id: 'v1' });
    const service = new ProductService(prisma as any, {} as any, new InventoryService(prisma as any));

    await service.updateVariant('store-a', 'p1', 'v1', { attributeValueIds: [] } as any);

    expect(prisma.__tx.productVariantAttribute.deleteMany).toHaveBeenCalledWith({
      where: { productVariantId: 'v1' },
    });
    expect(prisma.__tx.productVariantAttribute.createMany).not.toHaveBeenCalled();
  });
});

describe('ProductService - response shaping', () => {
  it('storefront response exposes flexible attributes as {name, value} pairs', async () => {
    const prisma = makePrisma();
    prisma.product.findFirst = jest.fn().mockResolvedValue({
      id: 'p1',
      variants: [
        {
          id: 'v1',
          size: 'M',
          color: 'Black',
          attributes: [
            { attributeValue: { value: 'M', attribute: { name: 'Size' } } },
          ],
        },
      ],
    });
    const storeService = {
      findActiveBySlug: jest.fn().mockResolvedValue({ id: 'store-a', slug: 'store-a' }),
    };
    const service = new ProductService(prisma as any, storeService as any, new InventoryService(prisma as any));

    const result = await service.findOnePublicBySlug('store-a', 'some-product');

    expect(result.data.variants[0].attributes).toEqual([{ name: 'Size', value: 'M' }]);
    expect(result.data.variants[0].size).toBe('M');
    expect(result.data.variants[0].color).toBe('Black');
  });

  it('preserves legacy size/color fields for variants with no flexible attributes', async () => {
    const prisma = makePrisma();
    prisma.product.findFirst = jest.fn().mockResolvedValue({
      id: 'p1',
      variants: [{ id: 'v1', size: 'L', color: 'Red', attributes: [] }],
    });
    const service = new ProductService(prisma as any, {} as any, new InventoryService(prisma as any));

    const result = await service.findOne('store-a', 'p1');

    expect(result.data.variants[0].size).toBe('L');
    expect(result.data.variants[0].color).toBe('Red');
    expect(result.data.variants[0].attributes).toEqual([]);
  });
});

describe('ProductService - inventory integration', () => {
  it('a new variant gets its Inventory row and INITIAL movement in the same transaction, matching its stock', async () => {
    const prisma = makePrisma();
    prisma.product.findFirst = jest.fn().mockResolvedValue({ id: 'p1' });
    const service = new ProductService(prisma as any, {} as any, new InventoryService(prisma as any));

    await service.addVariant('store-a', 'p1', {
      name: 'V', price: 10, sku: 'SKU-1', size: 'M', stock: 7,
    } as any);

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.__tx.inventory.create).toHaveBeenCalledWith({
      data: { storeId: 'store-a', productVariantId: 'variant-1', quantity: 7, reservedQuantity: 0 },
    });
    expect(prisma.__tx.inventoryMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ type: 'INITIAL', quantity: 7, previousQuantity: 0, newQuantity: 7 }),
    });
  });

  it('product creation creates one Inventory row per nested variant', async () => {
    const prisma = makePrisma();
    const service = new ProductService(prisma as any, {} as any, new InventoryService(prisma as any));

    await service.create('store-a', {
      ...baseCreateDto,
      productVariants: [
        { name: 'A', price: 1, sku: 'A', size: 'M', stock: 3 },
        { name: 'B', price: 1, sku: 'B', size: 'L', stock: 0 },
      ],
    });

    expect(prisma.__tx.inventory.create).toHaveBeenCalledTimes(2);
    expect(prisma.__tx.inventoryMovement.create).toHaveBeenCalledTimes(2);
  });

  it('rolls back variant creation when initial stock is invalid', async () => {
    const prisma = makePrisma();
    prisma.product.findFirst = jest.fn().mockResolvedValue({ id: 'p1' });
    const service = new ProductService(prisma as any, {} as any, new InventoryService(prisma as any));

    await expect(
      service.addVariant('store-a', 'p1', {
        name: 'V', price: 10, sku: 'SKU-1', size: 'M', stock: -4,
      } as any),
    ).rejects.toThrow();
    expect(prisma.__tx.inventoryMovement.create).not.toHaveBeenCalled();
  });

  it('the generic variant update never writes stock, even if a caller smuggles it in', async () => {
    const prisma = makePrisma();
    prisma.product.findFirst = jest.fn().mockResolvedValue({ id: 'p1' });
    prisma.productVariant.findFirst = jest.fn().mockResolvedValue({ id: 'v1' });
    const service = new ProductService(prisma as any, {} as any, new InventoryService(prisma as any));

    await service.updateVariant('store-a', 'p1', 'v1', { name: 'X', stock: 9999 } as any);

    const data = prisma.__tx.productVariant.update.mock.calls[0][0].data;
    expect(data).not.toHaveProperty('stock');
  });
});

describe('ProductService - media in responses', () => {
  const galleryOrder = [{ sortOrder: 'asc' }, { createdAt: 'asc' }];
  const coverOrder = [{ isPrimary: 'desc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }];

  it('Q. admin product detail loads the full ordered gallery with only curated fields', async () => {
    const prisma = makePrisma();
    const media = [{ id: 'm1', url: 'https://cdn.example.com/1.jpg', altText: null, sortOrder: 0, isPrimary: true }];
    prisma.product.findFirst = jest.fn().mockResolvedValue({ id: 'p1', variants: [], media });
    const service = new ProductService(prisma as any, {} as any, new InventoryService(prisma as any));

    const res = await service.findOne('store-a', 'p1');

    const include = (prisma.product.findFirst as jest.Mock).mock.calls[0][0].include;
    expect(include.media).toEqual({
      select: { id: true, url: true, altText: true, sortOrder: true, isPrimary: true },
      orderBy: galleryOrder,
    });
    expect(include.media).not.toHaveProperty('take');
    expect(res.data.media).toEqual(media);
  });

  it('Q. create/update responses also carry the media gallery', async () => {
    const prisma = makePrisma();
    const service = new ProductService(prisma as any, {} as any, new InventoryService(prisma as any));
    await service.create('store-a', baseCreateDto);
    expect(prisma.__tx.product.findUnique.mock.calls[0][0].include.media).toBeDefined();

    prisma.product.findFirst = jest.fn().mockResolvedValue({ id: 'p1' });
    prisma.product.update = jest.fn().mockResolvedValue({ id: 'p1', variants: [], media: [] });
    await service.update('store-a', 'p1', { name: 'New' } as any);
    expect((prisma.product.update as jest.Mock).mock.calls[0][0].include.media).toBeDefined();
  });

  it('R. storefront detail exposes only url/altText/isPrimary, ordered by sortOrder', async () => {
    const prisma = makePrisma();
    prisma.product.findFirst = jest.fn().mockResolvedValue({
      id: 'p1',
      slug: 'shirt',
      variants: [],
      media: [{ url: 'https://cdn.example.com/1.jpg', altText: 'Front', isPrimary: true }],
    });
    const storeService = { findActiveBySlug: jest.fn().mockResolvedValue({ id: 'store-a' }) };
    const service = new ProductService(prisma as any, storeService as any, new InventoryService(prisma as any));

    const res = await service.findOnePublicBySlug('store-a', 'shirt');

    const select = (prisma.product.findFirst as jest.Mock).mock.calls[0][0].select;
    expect(select.media).toEqual({
      select: { url: true, altText: true, isPrimary: true },
      orderBy: galleryOrder,
    });
    expect(res.data.media).toEqual([
      { url: 'https://cdn.example.com/1.jpg', altText: 'Front', isPrimary: true },
    ]);
  });

  it('S. admin list fetches only the cover image in the same query (no per-product queries)', async () => {
    const prisma: any = makePrisma();
    prisma.productMedia = { findMany: jest.fn(), findFirst: jest.fn() };
    prisma.product.findMany = jest.fn().mockResolvedValue([
      { id: 'p1', variants: [], media: [] },
      { id: 'p2', variants: [], media: [] },
      { id: 'p3', variants: [], media: [] },
    ]);
    const service = new ProductService(prisma, {} as any, new InventoryService(prisma));

    await service.findAll('store-a', {} as any);

    expect(prisma.product.findMany).toHaveBeenCalledTimes(1);
    const include = prisma.product.findMany.mock.calls[0][0].include;
    expect(include.media).toMatchObject({ take: 1, orderBy: coverOrder });
    expect(prisma.productMedia.findMany).not.toHaveBeenCalled();
    expect(prisma.productMedia.findFirst).not.toHaveBeenCalled();
  });

  it('S. storefront list fetches only the cover image in the same query (no per-product queries)', async () => {
    const prisma: any = makePrisma();
    prisma.productMedia = { findMany: jest.fn(), findFirst: jest.fn() };
    prisma.product.findMany = jest.fn().mockResolvedValue([
      { id: 'p1', variants: [], media: [{ url: 'https://cdn.example.com/1.jpg', altText: null, isPrimary: true }] },
      { id: 'p2', variants: [], media: [] },
    ]);
    const storeService = { findActiveBySlug: jest.fn().mockResolvedValue({ id: 'store-a' }) };
    const service = new ProductService(prisma, storeService as any, new InventoryService(prisma));

    const res = await service.findAllPublic('store-a', {});

    expect(prisma.product.findMany).toHaveBeenCalledTimes(1);
    const select = prisma.product.findMany.mock.calls[0][0].select;
    expect(select.media).toEqual({
      select: { url: true, altText: true, isPrimary: true },
      orderBy: coverOrder,
      take: 1,
    });
    expect(prisma.productMedia.findMany).not.toHaveBeenCalled();
    expect(res.data[0].media).toHaveLength(1);
    expect(res.data[1].media).toEqual([]);
  });

  describe('storefront list category filter', () => {
    const setup = () => {
      const prisma: any = makePrisma();
      prisma.product.findMany = jest.fn().mockResolvedValue([]);
      prisma.product.count = jest.fn().mockResolvedValue(0);
      const storeService = { findActiveBySlug: jest.fn().mockResolvedValue({ id: 'store-a' }) };
      const service = new ProductService(prisma, storeService as any, new InventoryService(prisma));
      return { prisma, service };
    };

    it('scopes products to the active category resolved within the store', async () => {
      const { prisma, service } = setup();
      prisma.category.findFirst = jest.fn().mockResolvedValue({ id: 'cat-1' });

      await service.findAllPublic('store-a', { categorySlug: 'bakery' });

      expect(prisma.category.findFirst).toHaveBeenCalledWith({
        where: { storeId: 'store-a', slug: 'bakery', isActive: true },
        select: { id: true },
      });
      const where = prisma.product.findMany.mock.calls[0][0].where;
      expect(where).toMatchObject({ storeId: 'store-a', categoryId: 'cat-1' });
      expect(prisma.product.count.mock.calls[0][0].where).toBe(where);
    });

    it('404s for an unknown or inactive category slug', async () => {
      const { prisma, service } = setup();
      prisma.category.findFirst = jest.fn().mockResolvedValue(null);

      await expect(
        service.findAllPublic('store-a', { categorySlug: 'nope' }),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.product.findMany).not.toHaveBeenCalled();
    });

    it('never lists products from inactive categories', async () => {
      const { prisma, service } = setup();

      await service.findAllPublic('store-a', {});

      expect(prisma.category.findFirst).not.toHaveBeenCalled();
      expect(prisma.product.findMany.mock.calls[0][0].where.category).toEqual({ isActive: true });
    });
  });
});

describe('ProductMedia schema', () => {
  const schema = readFileSync(join(process.cwd(), 'prisma/schema.prisma'), 'utf8');
  const mediaModel = schema.match(/model ProductMedia \{[\s\S]*?\n\}/)![0];

  it('V. deleting a Product cascades to its ProductMedia rows (FK onDelete: Cascade)', () => {
    expect(mediaModel).toMatch(/product\s+Product\s+@relation\([^)]*onDelete: Cascade\)/);
  });

  it('V. deleting a Store cascades to its ProductMedia rows', () => {
    expect(mediaModel).toMatch(/store\s+Store\s+@relation\([^)]*onDelete: Cascade\)/);
  });
});
