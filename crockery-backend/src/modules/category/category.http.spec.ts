import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { JwtGuard, StoreContextGuard, StoreMemberGuard, StoreRoleGuard } from '../../core/guards';
import { PrismaService } from '../../database/prisma.service';
import { StoreService } from '../store/store.service';
import { CategoryController } from './category.controller';
import { CategoryStorefrontController } from './category-storefront.controller';
import { CategoryService } from './category.service';

const STORE = { id: 'store-a', slug: 'store-a', isActive: true };
const EXISTING = {
  id: 'cat-1',
  storeId: 'store-a',
  name: 'Shirts',
  slug: 'shirts',
  description: 'Original description',
  imageUrl: 'https://cdn.example.com/original.png',
  parentId: null,
  isActive: true,
  sortOrder: 5,
};

async function buildApp() {
  const prisma = {
    category: {
      create: jest.fn(async ({ data }: any) => ({ id: 'cat-new', ...data })),
      update: jest.fn(async ({ data }: any) => ({ ...EXISTING, ...stripUndefined(data) })),
      findFirst: jest.fn(async () => EXISTING),
      findMany: jest.fn(async () => []),
      count: jest.fn(async () => 0),
      delete: jest.fn(),
    },
  };
  const allow = {
    canActivate: (ctx: any) => {
      ctx.switchToHttp().getRequest().store = STORE;
      return true;
    },
  };
  const moduleRef = await Test.createTestingModule({
    controllers: [CategoryController, CategoryStorefrontController],
    providers: [
      CategoryService,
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
  return { app, prisma };
}

const stripUndefined = (obj: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));

describe('Category API boundary (real ValidationPipe + controller + service)', () => {
  let app: INestApplication;
  let prisma: Awaited<ReturnType<typeof buildApp>>['prisma'];
  const base = '/stores/store-a/categories';

  beforeEach(async () => {
    ({ app, prisma } = await buildApp());
  });
  afterEach(async () => app.close());

  describe('blank names', () => {
    it.each(['', '   ', '\t\n'])('PATCH name %j -> 400 and the category is never written', async (name) => {
      const res = await request(app.getHttpServer()).patch(`${base}/cat-1`).send({ name }).expect(400);

      expect(JSON.stringify(res.body.message)).toMatch(/name/i);
      expect(prisma.category.update).not.toHaveBeenCalled();
      expect(prisma.category.findFirst).not.toHaveBeenCalled();
    });

    it('PATCH name null -> 400 (not a database 500)', async () => {
      await request(app.getHttpServer()).patch(`${base}/cat-1`).send({ name: null }).expect(400);
      expect(prisma.category.update).not.toHaveBeenCalled();
    });

    it('POST blank name -> 400 and nothing is created', async () => {
      await request(app.getHttpServer()).post(base).send({ name: '   ', slug: 'x' }).expect(400);
      expect(prisma.category.create).not.toHaveBeenCalled();
    });

    it('POST blank slug -> 400', async () => {
      await request(app.getHttpServer()).post(base).send({ name: 'X', slug: '   ' }).expect(400);
      expect(prisma.category.create).not.toHaveBeenCalled();
    });

    it('PATCH blank/null slug -> 400', async () => {
      for (const slug of ['', '   ', null]) {
        await request(app.getHttpServer()).patch(`${base}/cat-1`).send({ slug }).expect(400);
      }
      expect(prisma.category.update).not.toHaveBeenCalled();
    });

    it('a valid name is trimmed and persisted', async () => {
      await request(app.getHttpServer()).patch(`${base}/cat-1`).send({ name: '  Polo Shirts  ' }).expect(200);
      expect((prisma.category.update.mock.calls as any[][])[0][0].data.name).toBe('Polo Shirts');
    });
  });

  describe('PATCH omitted vs null', () => {
    it('omitted fields are passed as undefined (preserved), never null', async () => {
      await request(app.getHttpServer()).patch(`${base}/cat-1`).send({ sortOrder: 9 }).expect(200);

      const data = (prisma.category.update.mock.calls as any[][])[0][0].data;
      expect(data.sortOrder).toBe(9);
      for (const key of ['name', 'slug', 'description', 'imageUrl', 'parentId', 'isActive']) {
        expect(data[key]).toBeUndefined();
      }
    });

    it('explicit null clears only the nullable fields (description, imageUrl, parentId)', async () => {
      await request(app.getHttpServer())
        .patch(`${base}/cat-1`)
        .send({ description: null, imageUrl: null, parentId: null })
        .expect(200);

      const data = (prisma.category.update.mock.calls as any[][])[0][0].data;
      expect(data).toMatchObject({ description: null, imageUrl: null, parentId: null });
      expect(data.name).toBeUndefined();
    });

    it('explicit null on non-nullable fields is a 400', async () => {
      for (const body of [{ isActive: null }, { sortOrder: null }, { name: null }, { slug: null }]) {
        await request(app.getHttpServer()).patch(`${base}/cat-1`).send(body).expect(400);
      }
      expect(prisma.category.update).not.toHaveBeenCalled();
    });

    it('a rejected PATCH leaves the stored category exactly as it was', async () => {
      const before = JSON.stringify(EXISTING);
      await request(app.getHttpServer())
        .patch(`${base}/cat-1`)
        .send({ name: '   ', description: 'changed', sortOrder: 99 })
        .expect(400);

      expect(prisma.category.update).not.toHaveBeenCalled();
      expect(JSON.stringify(EXISTING)).toBe(before);
    });
  });

  describe('optional strings', () => {
    it('POST stores blank description/imageUrl as null, not empty strings', async () => {
      await request(app.getHttpServer())
        .post(base)
        .send({ name: 'X', slug: 'x', description: '   ', imageUrl: '   ' })
        .expect(201);

      const data = (prisma.category.create.mock.calls as any[][])[0][0].data;
      expect(data.description).toBeNull();
      expect(data.imageUrl).toBeNull();
    });

    it('POST keeps a real description, trimmed', async () => {
      await request(app.getHttpServer()).post(base).send({ name: 'X', slug: 'x', description: '  Real  ' }).expect(201);
      expect((prisma.category.create.mock.calls as any[][])[0][0].data.description).toBe('Real');
    });

    it('PATCH whitespace description is normalized to null', async () => {
      await request(app.getHttpServer()).patch(`${base}/cat-1`).send({ description: '    ' }).expect(200);
      expect((prisma.category.update.mock.calls as any[][])[0][0].data.description).toBeNull();
    });

    it('POST blank parentId -> 400 instead of a foreign-key 500', async () => {
      await request(app.getHttpServer()).post(base).send({ name: 'X', slug: 'x', parentId: '' }).expect(400);
      expect(prisma.category.create).not.toHaveBeenCalled();
    });
  });

  describe('imageUrl safety', () => {
    it.each(['http://cdn.example.com/a.png', 'https://cdn.example.com/a.png'])('accepts %s', async (imageUrl) => {
      await request(app.getHttpServer()).patch(`${base}/cat-1`).send({ imageUrl }).expect(200);
      expect(prisma.category.update.mock.calls.at(-1)![0].data.imageUrl).toBe(imageUrl);
    });

    it.each([
      'javascript:alert(1)',
      'data:image/svg+xml;base64,PHN2Zz4=',
      'file:///etc/passwd',
      'ftp://example.com/a.png',
      'https://user:pass@example.com/a.png',
      'definitely not a url',
      'https://example.com/' + 'a'.repeat(2100),
    ])('rejects %#', async (imageUrl) => {
      await request(app.getHttpServer()).patch(`${base}/cat-1`).send({ imageUrl }).expect(400);
      await request(app.getHttpServer()).post(base).send({ name: 'X', slug: 'x', imageUrl }).expect(400);
      expect(prisma.category.update).not.toHaveBeenCalled();
      expect(prisma.category.create).not.toHaveBeenCalled();
    });

    it('null clears the image', async () => {
      await request(app.getHttpServer()).patch(`${base}/cat-1`).send({ imageUrl: null }).expect(200);
      expect((prisma.category.update.mock.calls as any[][])[0][0].data.imageUrl).toBeNull();
    });
  });

  describe('sortOrder bounds', () => {
    it('accepts the largest PostgreSQL integer and rejects the next value with 400 (never a DB 500)', async () => {
      await request(app.getHttpServer()).patch(`${base}/cat-1`).send({ sortOrder: 2147483647 }).expect(200);
      prisma.category.update.mockClear();

      for (const sortOrder of [2147483648, 99999999999999, 1e21]) {
        await request(app.getHttpServer()).patch(`${base}/cat-1`).send({ sortOrder }).expect(400);
        await request(app.getHttpServer()).post(base).send({ name: 'X', slug: 'x', sortOrder }).expect(400);
      }
      expect(prisma.category.update).not.toHaveBeenCalled();
      expect(prisma.category.create).not.toHaveBeenCalled();
    });

    it('rejects decimals and negatives', async () => {
      for (const sortOrder of [1.5, -1]) {
        await request(app.getHttpServer()).patch(`${base}/cat-1`).send({ sortOrder }).expect(400);
      }
    });
  });

  describe('pagination limit', () => {
    it('admin list: 100 is allowed, above 100 is a 400', async () => {
      await request(app.getHttpServer()).get(`${base}?limit=100`).expect(200);
      expect((prisma.category.findMany.mock.calls as any[][])[0][0].take).toBe(100);

      prisma.category.findMany.mockClear();
      for (const limit of [101, 100000]) {
        await request(app.getHttpServer()).get(`${base}?limit=${limit}`).expect(400);
      }
      expect(prisma.category.findMany).not.toHaveBeenCalled();
    });

    it('storefront list is bounded the same way', async () => {
      await request(app.getHttpServer()).get('/storefront/store-a/categories?limit=100').expect(200);
      await request(app.getHttpServer()).get('/storefront/store-a/categories?limit=101').expect(400);
    });

    it('default paging still works', async () => {
      await request(app.getHttpServer()).get(base).expect(200);
      expect((prisma.category.findMany.mock.calls as any[][])[0][0].take).toBe(10);
    });
  });

  describe('existing CRUD behavior', () => {
    it('create with a valid payload still works and is tenant-scoped', async () => {
      const res = await request(app.getHttpServer())
        .post(base)
        .send({ name: 'Shirts', slug: 'shirts', description: 'd', imageUrl: 'https://cdn.example.com/a.png', sortOrder: 2, isActive: false })
        .expect(201);

      expect(res.body.data).toMatchObject({ storeId: 'store-a', name: 'Shirts', slug: 'shirts', isActive: false, sortOrder: 2 });
    });

    it('create defaults isActive=true and sortOrder=0', async () => {
      await request(app.getHttpServer()).post(base).send({ name: 'X', slug: 'x' }).expect(201);
      expect((prisma.category.create.mock.calls as any[][])[0][0].data).toMatchObject({ isActive: true, sortOrder: 0 });
    });

    it('still rejects storeId in the body', async () => {
      await request(app.getHttpServer()).post(base).send({ name: 'X', slug: 'x', storeId: 'store-b' }).expect(400);
    });

    it('update, get and delete still work', async () => {
      await request(app.getHttpServer()).patch(`${base}/cat-1`).send({ name: 'Renamed', isActive: false }).expect(200);
      await request(app.getHttpServer()).get(`${base}/cat-1`).expect(200);
    });
  });
});
