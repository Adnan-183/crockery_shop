import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Prisma } from '@prisma/client';
import request from 'supertest';
import { JwtGuard, StoreContextGuard, StoreMemberGuard, StoreRoleGuard } from '../../core/guards';
import { PrismaService } from '../../database/prisma.service';
import { InventoryService } from '../inventory/inventory.service';
import { StoreService } from '../store/store.service';
import { ProductController } from './product.controller';
import { ProductStorefrontController } from './product-storefront.controller';
import { ProductService } from './product.service';

const STORE = { id: 'store-a', slug: 'store-a', isActive: true };

const p2002 = (fields: string[]) =>
  new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'test',
    meta: { modelName: 'X', driverAdapterError: { cause: { constraint: { fields } } } },
  });

async function buildApp() {
  const products = [
    { id: 'p-live', storeId: 'store-a', isDeleted: false },
    { id: 'p-deleted', storeId: 'store-a', isDeleted: true },
    { id: 'p-other', storeId: 'store-b', isDeleted: false },
  ];
  const variants = [
    { id: 'v-live', productId: 'p-live', storeId: 'store-a' },
    { id: 'v-deleted', productId: 'p-deleted', storeId: 'store-a' },
  ];
  const matches = (row: any, where: any) =>
    Object.entries(where ?? {}).every(([k, v]) => (typeof v === 'object' && v !== null ? true : row[k] === v));

  const tx = {
    product: {
      create: jest.fn(async ({ data }: any) => ({ id: 'new-product', ...data })),
      findUnique: jest.fn(async () => ({ id: 'new-product', variants: [], media: [] })),
    },
    productVariant: {
      create: jest.fn(async ({ data }: any) => ({ id: `new-variant-${Math.random()}`, ...data })),
      update: jest.fn(async () => ({ id: 'v-live' })),
      findUnique: jest.fn(async () => ({ id: 'v-live', attributes: [] })),
    },
    productVariantAttribute: { createMany: jest.fn(), deleteMany: jest.fn() },
    inventory: { create: jest.fn(async () => ({ id: 'inv-1' })) },
    inventoryMovement: { create: jest.fn(async () => ({})) },
  };

  const prisma: any = {
    category: { findFirst: jest.fn(async () => ({ id: 'cat-1', storeId: 'store-a' })) },
    attributeValue: { findMany: jest.fn(async () => []) },
    product: {
      // Honors the isDeleted filter exactly like the database would.
      findFirst: jest.fn(async ({ where }: any) => products.find((p) => matches(p, where)) ?? null),
      findMany: jest.fn(async () => []),
      count: jest.fn(async () => 0),
      update: jest.fn(async ({ where }: any) => ({ ...products.find((p) => p.id === where.id), variants: [], media: [] })),
    },
    productVariant: {
      findFirst: jest.fn(async ({ where }: any) => variants.find((v) => matches(v, where)) ?? null),
      findMany: jest.fn(async () => []),
      delete: jest.fn(async () => ({})),
    },
    $transaction: jest.fn(async (cb: any) => cb(tx)),
  };

  const allow = {
    canActivate: (ctx: any) => {
      ctx.switchToHttp().getRequest().store = STORE;
      return true;
    },
  };
  const moduleRef = await Test.createTestingModule({
    controllers: [ProductController, ProductStorefrontController],
    providers: [
      ProductService,
      InventoryService,
      { provide: PrismaService, useValue: prisma },
      { provide: StoreService, useValue: { findActiveBySlug: jest.fn(async () => STORE) } },
    ],
  })
    .overrideGuard(JwtGuard).useValue(allow)
    .overrideGuard(StoreContextGuard).useValue(allow)
    .overrideGuard(StoreMemberGuard).useValue(allow)
    .overrideGuard(StoreRoleGuard).useValue(allow)
    .compile();

  const app = moduleRef.createNestApplication();
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.init();
  return { app, prisma, tx };
}

const variant = (extra: object = {}) => ({ name: 'Red', price: 100, sku: 'SKU-1', size: 'M', stock: 5, ...extra });
const product = (extra: object = {}) => ({ title: 'Shirt', categoryId: 'cat-1', productVariants: [variant()], ...extra });

describe('Product API boundary (real ValidationPipe + controllers + service)', () => {
  let app: INestApplication;
  let prisma: Awaited<ReturnType<typeof buildApp>>['prisma'];
  let tx: Awaited<ReturnType<typeof buildApp>>['tx'];
  const base = '/stores/store-a/products';
  const http = () => request(app.getHttpServer());

  beforeEach(async () => {
    ({ app, prisma, tx } = await buildApp());
  });
  afterEach(async () => app.close());

  const nothingWritten = () => {
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.product.update).not.toHaveBeenCalled();
    expect(prisma.productVariant.delete).not.toHaveBeenCalled();
  };

  describe('malformed input is a 400, never a Prisma/Postgres 500', () => {
    it.each([
      ['title null', { title: null }],
      ['title blank', { title: '   ' }],
      ['categoryId null', { categoryId: null }],
      ['no variants', { productVariants: [] }],
      ['variants not an array', { productVariants: 'x' }],
      ['variant name null', { productVariants: [variant({ name: null })] }],
      ['variant name blank', { productVariants: [variant({ name: '  ' })] }],
      ['price "abc"', { productVariants: [variant({ price: 'abc' })] }],
      ['price null', { productVariants: [variant({ price: null })] }],
      ['price negative', { productVariants: [variant({ price: -5 })] }],
      ['price too precise', { productVariants: [variant({ price: 0.1 + 0.2 })] }],
      ['price overflowing numeric', { productVariants: [variant({ price: 1e40 })] }],
      ['stock negative', { productVariants: [variant({ stock: -1 })] }],
      ['stock decimal', { productVariants: [variant({ stock: 1.5 })] }],
      ['stock "abc"', { productVariants: [variant({ stock: 'abc' })] }],
      ['stock int4 overflow', { productVariants: [variant({ stock: 2147483648 })] }],
      ['discount > 100', { productVariants: [variant({ discount: 101 })] }],
      ['discount negative', { productVariants: [variant({ discount: -1 })] }],
      ['discount "abc"', { productVariants: [variant({ discount: 'abc' })] }],
    ])('POST product: %s', async (_label, extra) => {
      await http().post(base).send(product(extra)).expect(400);
      nothingWritten();
    });

    it.each([
      ['name null', { name: null }],
      ['name blank', { name: '   ' }],
      ['categoryId null', { categoryId: null }],
    ])('PATCH product: %s (and the product is never written)', async (_label, body) => {
      await http().patch(`${base}/p-live`).send(body).expect(400);
      nothingWritten();
    });

    it.each([
      ['price null', { price: null }],
      ['price "abc"', { price: 'abc' }],
      ['price negative', { price: -1 }],
      ['discount 150', { discount: 150 }],
      ['discount null', { discount: null }],
      ['name null', { name: null }],
      ['sku blank', { sku: '' }],
      ['size null', { size: null }],
      ['attributeValueIds null', { attributeValueIds: null }],
      ['stock (no generic stock PATCH)', { stock: 5 }],
    ])('PATCH variant: %s', async (_label, body) => {
      await http().patch(`${base}/p-live/variants/v-live`).send(body).expect(400);
      nothingWritten();
    });

    it('POST variant validates the same way', async () => {
      for (const body of [variant({ price: 'abc' }), variant({ stock: 2147483648 }), variant({ name: null }), variant({ discount: 101 })]) {
        await http().post(`${base}/p-live/variants`).send(body).expect(400);
      }
      nothingWritten();
    });
  });

  describe('price / discount / stock contract', () => {
    it('create stores numbers for price, discount and stock', async () => {
      await http().post(base).send(product({ productVariants: [variant({ price: 19.99, discount: 10, stock: 7 })] })).expect(201);

      const data = (tx.productVariant.create.mock.calls as any[][])[0][0].data;
      expect(data).toMatchObject({ price: 19.99, discount: 10, stock: 7, storeId: 'store-a' });
    });

    it('create and update accept discount in the SAME representations (number or numeric string) and normalize to a number', async () => {
      await http().post(base).send(product({ productVariants: [variant({ discount: '10' })] })).expect(201);
      expect((tx.productVariant.create.mock.calls as any[][])[0][0].data.discount).toBe(10);

      await http().post(base).send(product({ productVariants: [variant({ sku: 'S2', discount: 10 })] })).expect(201);
      expect(tx.productVariant.create.mock.calls[1][0].data.discount).toBe(10);

      for (const discount of [10, '10']) {
        await http().patch(`${base}/p-live/variants/v-live`).send({ discount }).expect(200);
      }
      const updates = tx.productVariant.update.mock.calls.map((c: any) => c[0].data.discount);
      expect(updates).toEqual([10, 10]);
    });

    it('a numeric-string stock is accepted and stored as an integer number', async () => {
      await http().post(base).send(product({ productVariants: [variant({ stock: '9' })] })).expect(201);
      expect((tx.productVariant.create.mock.calls as any[][])[0][0].data.stock).toBe(9);
    });

    it('accepts the boundaries: price 0 and max, discount 0 and 100, stock 0 and int4 max', async () => {
      for (const v of [variant({ price: 0, discount: 0, stock: 0 }), variant({ sku: 'S2', price: 999999999999.99, discount: 100, stock: 2147483647 })]) {
        await http().post(base).send(product({ productVariants: [v] })).expect(201);
      }
    });
  });

  describe('description and color are genuinely optional', () => {
    it('create works without them and stores no description/color (null), not empty strings', async () => {
      await http().post(base).send(product()).expect(201);

      expect((tx.product.create.mock.calls as any[][])[0][0].data.description).toBeUndefined();
      expect((tx.productVariant.create.mock.calls as any[][])[0][0].data.color).toBeUndefined();
    });

    it('blank description/color normalize to null', async () => {
      await http().post(base).send(product({ description: '   ', productVariants: [variant({ color: '  ' })] })).expect(201);

      expect((tx.product.create.mock.calls as any[][])[0][0].data.description).toBeNull();
      expect((tx.productVariant.create.mock.calls as any[][])[0][0].data.color).toBeNull();
    });

    it('PATCH: null clears description and color; omitted fields are never nulled', async () => {
      await http().patch(`${base}/p-live`).send({ description: null }).expect(200);
      const productData = (prisma.product.update.mock.calls as any[][])[0][0].data;
      expect(productData.description).toBeNull();
      expect(productData.name).toBeUndefined();
      expect(productData.categoryId).toBeUndefined();

      await http().patch(`${base}/p-live/variants/v-live`).send({ color: null }).expect(200);
      const variantData = (tx.productVariant.update.mock.calls as any[][])[0][0].data;
      expect(variantData.color).toBeNull();
      expect(variantData.price).toBeUndefined();
      expect(variantData.name).toBeUndefined();
    });
  });

  describe('initial inventory stays correct', () => {
    it('creates one Inventory row and one INITIAL ledger movement per variant with the initial stock', async () => {
      await http().post(base).send(product({ productVariants: [variant({ stock: 12 }), variant({ sku: 'S2', stock: 0 })] })).expect(201);

      expect(tx.inventory.create).toHaveBeenCalledTimes(2);
      expect((tx.inventory.create.mock.calls as any[][])[0][0].data).toMatchObject({ storeId: 'store-a', quantity: 12 });
      expect((tx.inventory.create.mock.calls as any[][])[1][0].data).toMatchObject({ quantity: 0 });
      expect(tx.inventoryMovement.create).toHaveBeenCalledTimes(2);
      expect((tx.inventoryMovement.create.mock.calls as any[][])[0][0].data).toMatchObject({ type: 'INITIAL', quantity: 12, previousQuantity: 0, newQuantity: 12 });
    });

    it('a rejected variant creates no inventory at all', async () => {
      await http().post(base).send(product({ productVariants: [variant({ stock: -1 })] })).expect(400);
      expect(tx.inventory.create).not.toHaveBeenCalled();
    });
  });

  describe('soft-deleted products are not mutable through store routes', () => {
    it('GET detail -> 404', async () => {
      await http().get(`${base}/p-deleted`).expect(404);
      await http().get(`${base}/p-live`).expect(200);
    });

    it('PATCH product -> 404 and nothing is written', async () => {
      await http().patch(`${base}/p-deleted`).send({ name: 'Zombie' }).expect(404);
      expect(prisma.product.update).not.toHaveBeenCalled();
    });

    it('POST variant -> 404 and no variant/inventory is created', async () => {
      await http().post(`${base}/p-deleted/variants`).send(variant()).expect(404);
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(tx.productVariant.create).not.toHaveBeenCalled();
      expect(tx.inventory.create).not.toHaveBeenCalled();
    });

    it('PATCH variant -> 404 and nothing is written', async () => {
      await http().patch(`${base}/p-deleted/variants/v-deleted`).send({ price: 1 }).expect(404);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('DELETE variant -> 404 and nothing is deleted', async () => {
      await http().delete(`${base}/p-deleted/variants/v-deleted`).expect(404);
      expect(prisma.productVariant.delete).not.toHaveBeenCalled();
    });

    it('DELETE product again -> 404 (already deleted); a live product still deletes', async () => {
      await http().delete(`${base}/p-deleted`).expect(404);
      await http().delete(`${base}/p-live`).expect(200);
      expect(prisma.product.update).toHaveBeenCalledTimes(1);
      expect((prisma.product.update.mock.calls as any[][])[0][0]).toEqual({ where: { id: 'p-live' }, data: { isDeleted: true } });
    });

    it('a deleted product looks identical to a missing/foreign one (no information leak)', async () => {
      const deleted = await http().get(`${base}/p-deleted`).expect(404);
      const missing = await http().get(`${base}/nope`).expect(404);
      const foreign = await http().get(`${base}/p-other`).expect(404);
      expect(deleted.body.message).toBe(missing.body.message);
      expect(foreign.body.message).toBe(missing.body.message);
    });

    it('the live product keeps working normally', async () => {
      await http().patch(`${base}/p-live`).send({ name: 'Renamed' }).expect(200);
      await http().patch(`${base}/p-live/variants/v-live`).send({ price: 12.5 }).expect(200);
      await http().post(`${base}/p-live/variants`).send(variant({ sku: 'NEW' })).expect(201);
    });
  });

  describe('pagination', () => {
    it.each(['page=0', 'page=-1', 'page=abc', 'page=1.5', 'limit=0', 'limit=101', 'limit=100000', 'limit=abc'])(
      'admin list rejects ?%s with 400 before querying',
      async (query) => {
        await http().get(`${base}?${query}`).expect(400);
        expect(prisma.product.findMany).not.toHaveBeenCalled();
      },
    );

    it('admin list: limit=100 is the largest allowed page and defaults are unchanged', async () => {
      await http().get(`${base}?limit=100`).expect(200);
      expect((prisma.product.findMany.mock.calls as any[][])[0][0].take).toBe(100);
      await http().get(base).expect(200);
      expect(prisma.product.findMany.mock.calls[1][0]).toMatchObject({ take: 10, skip: 0 });
    });

    it('storefront list is bounded identically', async () => {
      await http().get('/storefront/store-a/products?page=0').expect(400);
      await http().get('/storefront/store-a/products?limit=101').expect(400);
      await http().get('/storefront/store-a/products?limit=100').expect(200);
    });
  });

  describe('search is literal', () => {
    it('escapes %, _ and backslash before they reach the LIKE pattern (admin and storefront)', async () => {
      for (const [raw, escaped] of [['%', '\\%'], ['100%', '100\\%'], ['a_b', 'a\\_b'], ['\\', '\\\\']]) {
        await http().get(`${base}`).query({ search: raw }).expect(200);
        expect(prisma.product.findMany.mock.calls.at(-1)[0].where.name.contains).toBe(escaped);
        expect(prisma.product.count.mock.calls.at(-1)[0].where.name.contains).toBe(escaped);

        await http().get('/storefront/store-a/products').query({ search: raw }).expect(200);
        expect(prisma.product.findMany.mock.calls.at(-1)[0].where.name.contains).toBe(escaped);
      }
    });

    it('plain search text is passed through unchanged, still store-scoped and excluding deleted products', async () => {
      await http().get(base).query({ search: 'wool shirt' }).expect(200);
      expect((prisma.product.findMany.mock.calls as any[][])[0][0].where).toMatchObject({
        storeId: 'store-a',
        isDeleted: false,
        name: { contains: 'wool shirt', mode: 'insensitive' },
      });
    });
  });

  describe('slug generation', () => {
    const slugOfCall = (n = 0) => tx.product.create.mock.calls[n][0].data.slug as string;

    it('keeps normal human-readable slugs exactly as before', async () => {
      for (const [title, slug] of [['iPhone 13', 'iphone-13'], ['Red Shirt', 'red-shirt'], ['  Padded   Title ', 'padded-title']]) {
        tx.product.create.mockClear();
        await http().post(base).send(product({ title })).expect(201);
        expect(slugOfCall()).toBe(slug);
      }
    });

    it('folds accents instead of dropping the letters ("Café" -> "cafe", not "caf")', async () => {
      await http().post(base).send(product({ title: 'Café  Crème - Brûlée!' })).expect(201);
      expect(slugOfCall()).toBe('cafe-creme-brulee');
      await http().post(base).send(product({ title: 'Ünïcode 手机' })).expect(201);
      expect(slugOfCall(1)).toBe('unicode');
    });

    it.each(['手机', 'کرتا', 'ラップトップ', '!!!', '---', '🙂🙂'])('Unicode/symbol-only title %j gets a safe non-empty slug', async (title) => {
      await http().post(base).send(product({ title })).expect(201);
      expect(slugOfCall()).toMatch(/^product-[0-9a-f]{8}$/);
    });

    it('a second Unicode-only product does not collide with the first (even with the same title)', async () => {
      await http().post(base).send(product({ title: '手机' })).expect(201);
      await http().post(base).send(product({ title: '手机' })).expect(201);
      expect(slugOfCall(0)).not.toBe(slugOfCall(1));
      expect(slugOfCall(0)).not.toBe('');
    });

    it('never produces an empty slug', async () => {
      await http().post(base).send(product({ title: '手机' })).expect(201);
      expect(slugOfCall()).not.toBe('');
    });

    it('a fallback slug already taken in the store is retried, not reused', async () => {
      prisma.product.findFirst
        .mockResolvedValueOnce({ id: 'someone-elses' }) // first candidate taken
        .mockResolvedValue(null);
      await http().post(base).send(product({ title: '手机' })).expect(201);
      const lookups = prisma.product.findFirst.mock.calls.map((c: any) => c[0].where.slug);
      expect(lookups).toHaveLength(2);
      expect(slugOfCall()).toBe(lookups[1]);
    });

    it('gives up with a 409 if it cannot find a free fallback slug', async () => {
      prisma.product.findFirst.mockResolvedValue({ id: 'taken' });
      await http().post(base).send(product({ title: '手机' })).expect(409);
    });
  });

  describe('duplicate conflicts identify SKU vs slug', () => {
    it('duplicate SKU -> 409 naming the SKU', async () => {
      tx.productVariant.create.mockRejectedValueOnce(p2002(['storeId', 'sku']));
      const res = await http().post(base).send(product()).expect(409);
      expect(res.body.message).toBe('A variant with this SKU already exists in this store');
    });

    it('duplicate slug -> 409 naming the product name/slug', async () => {
      tx.product.create.mockRejectedValueOnce(p2002(['storeId', 'slug']));
      const res = await http().post(base).send(product()).expect(409);
      expect(res.body.message).toBe('A product with this name/slug already exists in this store');
    });

    it('SKU conflicts are also reported by add-variant and update-variant', async () => {
      tx.productVariant.create.mockRejectedValueOnce(p2002(['storeId', 'sku']));
      const added = await http().post(`${base}/p-live/variants`).send(variant()).expect(409);
      expect(added.body.message).toMatch(/SKU/);

      tx.productVariant.update.mockRejectedValueOnce(p2002(['storeId', 'sku']));
      const updated = await http().patch(`${base}/p-live/variants/v-live`).send({ sku: 'DUP' }).expect(409);
      expect(updated.body.message).toMatch(/SKU/);
    });

    it('an unidentifiable unique violation keeps the generic message', async () => {
      tx.product.create.mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError('x', { code: 'P2002', clientVersion: 'test' }),
      );
      const res = await http().post(base).send(product()).expect(409);
      expect(res.body.message).toBe('A product or variant with this slug/SKU already exists in this store');
    });
  });
});
