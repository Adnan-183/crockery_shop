import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ProductMediaService } from './product-media.service';

interface Row {
  id: string;
  storeId: string;
  productId: string;
  url: string;
  altText: string | null;
  sortOrder: number;
  isPrimary: boolean;
  createdAt: Date;
}

/** Minimal in-memory Prisma double for `product` + `productMedia`, enough to exercise real invariants. */
function makeFakeDb(products: { id: string; storeId: string; isDeleted?: boolean }[]) {
  const rows: Row[] = [];
  let seq = 0;

  const matches = (row: any, where: any = {}) =>
    Object.entries(where).every(([k, v]) => row[k] === v);

  const sorted = (list: Row[], orderBy: any[] = []) =>
    [...list].sort((a: any, b: any) => {
      for (const clause of orderBy) {
        const [field, dir] = Object.entries(clause)[0] as [string, string];
        const av = a[field] instanceof Date ? a[field].getTime() : a[field];
        const bv = b[field] instanceof Date ? b[field].getTime() : b[field];
        if (av === bv) continue;
        const cmp = av < bv ? -1 : 1;
        return dir === 'desc' ? -cmp : cmp;
      }
      return 0;
    });

  const pick = (row: Row, select?: Record<string, boolean>) => {
    if (!select) return { ...row };
    return Object.fromEntries(
      Object.keys(select).filter((k) => select[k]).map((k) => [k, (row as any)[k]]),
    );
  };

  const productMedia = {
    count: jest.fn(async ({ where }: any) => rows.filter((r) => matches(r, where)).length),
    create: jest.fn(async ({ data, select }: any) => {
      seq += 1;
      const row: Row = {
        id: `m${seq}`,
        altText: null,
        sortOrder: 0,
        isPrimary: false,
        createdAt: new Date(2026, 0, 1, 0, 0, seq),
        ...data,
      };
      rows.push(row);
      return pick(row, select);
    }),
    findFirst: jest.fn(async ({ where, orderBy, select }: any) => {
      const found = sorted(rows.filter((r) => matches(r, where)), orderBy)[0];
      return found ? pick(found, select) : null;
    }),
    findMany: jest.fn(async ({ where, orderBy, select }: any) =>
      sorted(rows.filter((r) => matches(r, where)), orderBy).map((r) => pick(r, select)),
    ),
    update: jest.fn(async ({ where, data, select }: any) => {
      const row = rows.find((r) => r.id === where.id)!;
      for (const [k, v] of Object.entries(data)) if (v !== undefined) (row as any)[k] = v;
      return pick(row, select);
    }),
    updateMany: jest.fn(async ({ where, data }: any) => {
      const targets = rows.filter((r) => matches(r, where));
      targets.forEach((r) => Object.assign(r, data));
      return { count: targets.length };
    }),
    delete: jest.fn(async ({ where }: any) => {
      const idx = rows.findIndex((r) => r.id === where.id);
      return rows.splice(idx, 1)[0];
    }),
  };

  const productModel = {
    findFirst: jest.fn(async ({ where }: any) =>
      products.find(
        (p) =>
          p.id === where.id &&
          p.storeId === where.storeId &&
          (where.isDeleted === undefined || !!p.isDeleted === where.isDeleted),
      ) ?? null,
    ),
  };

  // Tagged-template lock query: values are [productId, storeId].
  const $queryRaw = jest.fn(async (_s: TemplateStringsArray, productId: string, storeId: string) =>
    products.filter((p) => p.id === productId && p.storeId === storeId && !p.isDeleted),
  );

  const db: any = { productMedia, product: productModel, $queryRaw };
  db.$transaction = jest.fn((cb: any) => cb(db));

  return { db, rows, primariesOf: (pid: string) => rows.filter((r) => r.productId === pid && r.isPrimary) };
}

/** Uploads not configured: every URL is external, nothing is ever deleted. */
const noStorage: any = {
  assertUsableMediaUrl: jest.fn(),
  isStoreImageUrl: () => false,
  deleteImage: jest.fn(),
};

const STORE_A = 'store-a';
const STORE_B = 'store-b';

function setup() {
  const fake = makeFakeDb([
    { id: 'prod-a', storeId: STORE_A },
    { id: 'prod-a2', storeId: STORE_A },
    { id: 'prod-b', storeId: STORE_B },
    { id: 'prod-a-deleted', storeId: STORE_A, isDeleted: true },
  ]);
  return { ...fake, service: new ProductMediaService(fake.db, noStorage) };
}

const img = (n: number, extra: any = {}) => ({ url: `https://cdn.example.com/${n}.jpg`, ...extra });

describe('ProductMediaService - primary image invariant', () => {
  it('A. the first image becomes primary even when isPrimary is omitted', async () => {
    const { service } = setup();
    const res = await service.create(STORE_A, 'prod-a', img(1));
    expect(res.data.isPrimary).toBe(true);
  });

  it('A. the first image becomes primary even when isPrimary is explicitly false', async () => {
    const { service } = setup();
    const res = await service.create(STORE_A, 'prod-a', img(1, { isPrimary: false }));
    expect(res.data.isPrimary).toBe(true);
  });

  it('B. a second image does not steal primary', async () => {
    const { service, primariesOf } = setup();
    const first = await service.create(STORE_A, 'prod-a', img(1));
    const second = await service.create(STORE_A, 'prod-a', img(2));

    expect(second.data.isPrimary).toBe(false);
    expect(primariesOf('prod-a').map((r) => r.id)).toEqual([first.data.id]);
  });

  it('C/D. creating with isPrimary=true demotes the previous primary; exactly one primary remains', async () => {
    const { service, primariesOf } = setup();
    await service.create(STORE_A, 'prod-a', img(1));
    const second = await service.create(STORE_A, 'prod-a', img(2, { isPrimary: true }));

    expect(second.data.isPrimary).toBe(true);
    expect(primariesOf('prod-a').map((r) => r.id)).toEqual([second.data.id]);
  });

  it('C/D. updating isPrimary=true on another image demotes the previous primary', async () => {
    const { service, primariesOf } = setup();
    const first = await service.create(STORE_A, 'prod-a', img(1));
    const second = await service.create(STORE_A, 'prod-a', img(2));

    const res = await service.update(STORE_A, 'prod-a', second.data.id, { isPrimary: true });

    expect(res.data.isPrimary).toBe(true);
    expect(primariesOf('prod-a').map((r) => r.id)).toEqual([second.data.id]);
    const stillFirst = (await service.findAll(STORE_A, 'prod-a')).data.find((m) => m.id === first.data.id);
    expect(stillFirst!.isPrimary).toBe(false);
  });

  it('D. re-sending isPrimary=true for the current primary is a harmless no-op', async () => {
    const { service, primariesOf } = setup();
    const first = await service.create(STORE_A, 'prod-a', img(1));
    await service.update(STORE_A, 'prod-a', first.data.id, { isPrimary: true });
    expect(primariesOf('prod-a')).toHaveLength(1);
  });

  it('never touches another product\'s primary (same store or different store)', async () => {
    const { service, primariesOf } = setup();
    await service.create(STORE_A, 'prod-a2', img(9));
    await service.create(STORE_B, 'prod-b', img(8));
    await service.create(STORE_A, 'prod-a', img(1));
    await service.create(STORE_A, 'prod-a', img(2, { isPrimary: true }));

    expect(primariesOf('prod-a2')).toHaveLength(1);
    expect(primariesOf('prod-b')).toHaveLength(1);
    expect(primariesOf('prod-a')).toHaveLength(1);
  });

  it('rejects unsetting the primary directly so a product never ends up with media but no primary', async () => {
    const { service } = setup();
    const first = await service.create(STORE_A, 'prod-a', img(1));
    await expect(
      service.update(STORE_A, 'prod-a', first.data.id, { isPrimary: false }),
    ).rejects.toThrow(BadRequestException);
  });

  it('locks the product row inside the transaction before writing', async () => {
    const { service, db } = setup();
    await service.create(STORE_A, 'prod-a', img(1));
    expect(db.$queryRaw).toHaveBeenCalledTimes(1);
    expect(db.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      db.productMedia.create.mock.invocationCallOrder[0],
    );
  });
});

describe('ProductMediaService - deletion', () => {
  async function seed() {
    const ctx = setup();
    const a = await ctx.service.create(STORE_A, 'prod-a', img(1, { sortOrder: 5 }));
    const b = await ctx.service.create(STORE_A, 'prod-a', img(2, { sortOrder: 2 }));
    const c = await ctx.service.create(STORE_A, 'prod-a', img(3, { sortOrder: 9 }));
    return { ...ctx, a: a.data, b: b.data, c: c.data };
  }

  it('N. deleting a non-primary image leaves the primary unchanged', async () => {
    const { service, primariesOf, a, b } = await seed();
    await service.remove(STORE_A, 'prod-a', b.id);
    expect(primariesOf('prod-a').map((r) => r.id)).toEqual([a.id]);
  });

  it('O. deleting the primary promotes the remaining image with the lowest sortOrder', async () => {
    const { service, primariesOf, a, b } = await seed();
    await service.remove(STORE_A, 'prod-a', a.id);
    expect(primariesOf('prod-a').map((r) => r.id)).toEqual([b.id]);
  });

  it('O. ties on sortOrder are broken by createdAt (oldest promoted)', async () => {
    const { service, primariesOf } = setup();
    const p = await service.create(STORE_A, 'prod-a', img(1));
    const older = await service.create(STORE_A, 'prod-a', img(2, { sortOrder: 1 }));
    await service.create(STORE_A, 'prod-a', img(3, { sortOrder: 1 }));

    await service.remove(STORE_A, 'prod-a', p.data.id);
    expect(primariesOf('prod-a').map((r) => r.id)).toEqual([older.data.id]);
  });

  it('P. deleting the final image leaves the product with no media and no primary', async () => {
    const { service, rows } = setup();
    const only = await service.create(STORE_A, 'prod-a', img(1));
    await service.remove(STORE_A, 'prod-a', only.data.id);

    expect(rows.filter((r) => r.productId === 'prod-a')).toHaveLength(0);
    expect((await service.findAll(STORE_A, 'prod-a')).data).toEqual([]);
  });

  it('promotion only considers the same product', async () => {
    const { service, primariesOf } = setup();
    const other = await service.create(STORE_A, 'prod-a2', img(50, { sortOrder: 0 }));
    const mine = await service.create(STORE_A, 'prod-a', img(1, { sortOrder: 7 }));

    await service.remove(STORE_A, 'prod-a', mine.data.id);

    expect(primariesOf('prod-a')).toHaveLength(0);
    expect(primariesOf('prod-a2').map((r) => r.id)).toEqual([other.data.id]);
  });
});

describe('ProductMediaService - ordering & response shape', () => {
  it('M. returns media ordered by sortOrder ASC then createdAt ASC', async () => {
    const { service } = setup();
    const c = await service.create(STORE_A, 'prod-a', img(1, { sortOrder: 2 }));
    const a = await service.create(STORE_A, 'prod-a', img(2, { sortOrder: 0 }));
    const b1 = await service.create(STORE_A, 'prod-a', img(3, { sortOrder: 1 }));
    const b2 = await service.create(STORE_A, 'prod-a', img(4, { sortOrder: 1 }));

    const ids = (await service.findAll(STORE_A, 'prod-a')).data.map((m) => m.id);
    expect(ids).toEqual([a.data.id, b1.data.id, b2.data.id, c.data.id]);
  });

  it('exposes only id, url, altText, sortOrder, isPrimary', async () => {
    const { service } = setup();
    const res = await service.create(STORE_A, 'prod-a', img(1, { altText: 'Front' }));
    expect(Object.keys(res.data).sort()).toEqual(['altText', 'id', 'isPrimary', 'sortOrder', 'url']);
    expect(res.data.altText).toBe('Front');
  });

  it('normalises an empty altText to null and can clear altText on update', async () => {
    const { service } = setup();
    const created = await service.create(STORE_A, 'prod-a', img(1, { altText: '' }));
    expect(created.data.altText).toBeNull();

    await service.update(STORE_A, 'prod-a', created.data.id, { altText: 'Side' });
    const cleared = await service.update(STORE_A, 'prod-a', created.data.id, { altText: null });
    expect(cleared.data.altText).toBeNull();
  });

  it('update never writes tenant/product identity columns', async () => {
    const { service, db } = setup();
    const m = await service.create(STORE_A, 'prod-a', img(1));
    await service.update(STORE_A, 'prod-a', m.data.id, {
      url: 'https://cdn.example.com/new.jpg',
      // a caller bypassing DTO validation must still not be able to move the row
      storeId: STORE_B,
      productId: 'prod-b',
    } as any);

    const data = db.productMedia.update.mock.calls[0][0].data;
    expect(data).not.toHaveProperty('storeId');
    expect(data).not.toHaveProperty('productId');
    expect(data.url).toBe('https://cdn.example.com/new.jpg');
  });
});

describe('ProductMediaService - tenant isolation', () => {
  it('E. Store A cannot read Store B product media', async () => {
    const { service, db } = setup();
    await service.create(STORE_B, 'prod-b', img(1));

    await expect(service.findAll(STORE_A, 'prod-b')).rejects.toThrow(NotFoundException);
    expect(db.productMedia.findMany).not.toHaveBeenCalled();
  });

  it('F. Store A cannot create media for a Store B product', async () => {
    const { service, rows } = setup();
    await expect(service.create(STORE_A, 'prod-b', img(1))).rejects.toThrow(NotFoundException);
    expect(rows).toHaveLength(0);
  });

  it('G. Store A cannot update Store B media', async () => {
    const { service, rows } = setup();
    const m = await service.create(STORE_B, 'prod-b', img(1));

    await expect(
      service.update(STORE_A, 'prod-b', m.data.id, { url: 'https://evil.example.com/x.jpg' }),
    ).rejects.toThrow(NotFoundException);
    expect(rows[0].url).toBe('https://cdn.example.com/1.jpg');
  });

  it('G. a Store A media id cannot be edited through a Store A product it does not belong to', async () => {
    const { service } = setup();
    const m = await service.create(STORE_A, 'prod-a', img(1));
    await expect(
      service.update(STORE_A, 'prod-a2', m.data.id, { sortOrder: 3 }),
    ).rejects.toThrow(NotFoundException);
  });

  it('H. Store A cannot delete Store B media', async () => {
    const { service, rows } = setup();
    const m = await service.create(STORE_B, 'prod-b', img(1));

    await expect(service.remove(STORE_A, 'prod-b', m.data.id)).rejects.toThrow(NotFoundException);
    expect(rows).toHaveLength(1);
  });

  it('uses the same NotFound for a foreign store and a missing product (no ownership leak)', async () => {
    const { service } = setup();
    const foreign = await service.findAll(STORE_A, 'prod-b').catch((e) => e);
    const missing = await service.findAll(STORE_A, 'does-not-exist').catch((e) => e);
    expect(foreign.message).toBe(missing.message);
  });

  it('treats a soft-deleted product as not found for media operations', async () => {
    const { service } = setup();
    await expect(service.create(STORE_A, 'prod-a-deleted', img(1))).rejects.toThrow(NotFoundException);
    await expect(service.findAll(STORE_A, 'prod-a-deleted')).rejects.toThrow(NotFoundException);
  });

  it('a missing media id on a valid product is NotFound', async () => {
    const { service } = setup();
    await expect(service.remove(STORE_A, 'prod-a', 'nope')).rejects.toThrow(NotFoundException);
  });

  it('writes storeId/productId from the route, never from the body', async () => {
    const { service, db } = setup();
    await service.create(STORE_A, 'prod-a', { ...img(1), storeId: STORE_B, productId: 'prod-b' } as any);

    const data = db.productMedia.create.mock.calls[0][0].data;
    expect(data.storeId).toBe(STORE_A);
    expect(data.productId).toBe('prod-a');
  });
});
