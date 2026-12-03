import {
  BadRequestException,
  ConflictException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  INestApplication,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { JwtGuard } from '../../core/guards';
import { PrismaService } from '../../database/prisma.service';
import { MAX_UPLOAD_BYTES } from './product-image-upload.constants';
import { ProductImageUploadController } from './product-image-upload.controller';
import { ProductMediaStorage } from './product-media-storage.service';
import { ProductMediaService } from './product-media.service';

// The Blob SDK is never called for real: no network, no credentials.
jest.mock('@vercel/blob', () => ({ del: jest.fn(async () => undefined) }));
jest.mock('@vercel/blob/client', () => ({
  generateClientTokenFromReadWriteToken: jest.fn(
    async (opts: any) => `client-token-for:${opts.pathname}`,
  ),
}));
const { del } = jest.requireMock<{ del: jest.Mock }>('@vercel/blob');
const { generateClientTokenFromReadWriteToken: generateToken } =
  jest.requireMock<{
    generateClientTokenFromReadWriteToken: jest.Mock;
  }>('@vercel/blob/client');

// A made-up token in the documented shape vercel_blob_rw_<storeId>_<secret>.
const TOKEN = 'vercel_blob_rw_TestStore123_notarealsecret';
const HOST = 'https://teststore123.public.blob.vercel-storage.com';
const ownUrl = (storeId: string, file = '0b4c-1.jpg') =>
  `${HOST}/stores/${storeId}/products/${file}`;

const storageWith = (token = TOKEN) =>
  new ProductMediaStorage(new ConfigService({ BLOB_READ_WRITE_TOKEN: token }));

const jpeg = { filename: 'shirt.JPG', contentType: 'image/jpeg', size: 1024 };

beforeEach(() => {
  del.mockReset().mockResolvedValue(undefined);
  generateToken.mockClear();
});

describe('ProductMediaStorage - upload tokens', () => {
  it('is refused (503) when no Blob token is configured', async () => {
    await expect(
      storageWith('').createUploadTicket('store-a', jpeg),
    ).rejects.toThrow(ServiceUnavailableException);
    expect(generateToken).not.toHaveBeenCalled();
  });

  it("issues a token bound to one new pathname in the store's folder, the declared type and the size limit", async () => {
    const before = Date.now();
    const ticket = await storageWith().createUploadTicket('store-a', jpeg);

    expect(ticket.pathname).toMatch(
      /^stores\/store-a\/products\/[0-9a-f-]{36}\.jpg$/,
    );
    expect(ticket.clientToken).toBe(`client-token-for:${ticket.pathname}`);
    const options = generateToken.mock.calls[0][0];
    expect(options).toEqual(
      expect.objectContaining({
        token: TOKEN,
        pathname: ticket.pathname,
        allowedContentTypes: ['image/jpeg'],
        maximumSizeInBytes: MAX_UPLOAD_BYTES,
        addRandomSuffix: false,
        allowOverwrite: false,
      }),
    );
    // Short-lived: minutes, not the SDK's default hour.
    expect(options.validUntil).toBeGreaterThan(before);
    expect(options.validUntil).toBeLessThanOrEqual(
      before + 10 * 60 * 1000 + 1000,
    );
  });

  it('never reuses a pathname, so two uploads of the same file cannot collide', async () => {
    const storage = storageWith();
    const a = await storage.createUploadTicket('store-a', jpeg);
    const b = await storage.createUploadTicket('store-a', jpeg);
    expect(a.pathname).not.toBe(b.pathname);
  });

  it.each([
    [
      'an unsupported type',
      { ...jpeg, contentType: 'image/svg+xml', filename: 'x.svg' },
    ],
    [
      'a non-image type',
      { ...jpeg, contentType: 'text/html', filename: 'x.html' },
    ],
    [
      'an extension that does not match the type',
      { ...jpeg, filename: 'shell.php' },
    ],
    ['a file name without an extension', { ...jpeg, filename: 'shirt' }],
    ['a disguised double extension', { ...jpeg, filename: 'x.jpg.exe' }],
    ['a file over 5 MB', { ...jpeg, size: MAX_UPLOAD_BYTES + 1 }],
  ])('rejects %s without issuing a token', async (_label, file) => {
    await expect(
      storageWith().createUploadTicket('store-a', file),
    ).rejects.toThrow(BadRequestException);
    expect(generateToken).not.toHaveBeenCalled();
  });
});

describe('ProductMediaStorage - which URLs belong to a store', () => {
  const storage = storageWith();

  it.each([
    ['its own upload', ownUrl('store-a'), true],
    ["another store's upload", ownUrl('store-b'), false],
    [
      'a path that climbs out of its folder',
      `${HOST}/stores/store-a/products/../../store-b/products/x.jpg`,
      false,
    ],
    [
      'an encoded path separator',
      `${HOST}/stores/store-a/products/..%2F..%2Fstore-b%2Fx.jpg`,
      false,
    ],
    ['a nested path', `${HOST}/stores/store-a/products/sub/x.jpg`, false],
    ['a query string', `${ownUrl('store-a')}?download=1`, false],
    [
      'a different Blob store',
      'https://otherstore.public.blob.vercel-storage.com/stores/store-a/products/x.jpg',
      false,
    ],
    [
      'an external host',
      'https://cdn.example.com/stores/store-a/products/x.jpg',
      false,
    ],
    ['plain http', ownUrl('store-a').replace('https:', 'http:'), false],
    ['garbage', 'not a url', false],
  ])('%s -> %p', (_label, url, expected) => {
    expect(storage.isStoreImageUrl('store-a', url)).toBe(expected);
  });

  it("refuses media that points at another store's upload, but keeps accepting external image URLs", () => {
    expect(() =>
      storage.assertUsableMediaUrl('store-a', ownUrl('store-b')),
    ).toThrow(BadRequestException);
    expect(() =>
      storage.assertUsableMediaUrl('store-a', ownUrl('store-a')),
    ).not.toThrow();
    expect(() =>
      storage.assertUsableMediaUrl(
        'store-a',
        'https://images.unsplash.com/photo-1.jpg',
      ),
    ).not.toThrow();
  });

  it("never deletes anything outside the caller's folder", async () => {
    expect(await storage.deleteImage('store-a', ownUrl('store-b'))).toBe(false);
    expect(
      await storage.deleteImage('store-a', 'https://cdn.example.com/x.jpg'),
    ).toBe(false);
    expect(del).not.toHaveBeenCalled();
  });

  it('deletes exactly one URL, and a storage failure is logged rather than thrown', async () => {
    expect(await storage.deleteImage('store-a', ownUrl('store-a'))).toBe(true);
    expect(del).toHaveBeenCalledWith(ownUrl('store-a'), { token: TOKEN });

    del.mockRejectedValueOnce(new Error('network down'));
    jest
      .spyOn((storage as any).logger, 'warn')
      .mockImplementation(() => undefined);
    expect(await storage.deleteImage('store-a', ownUrl('store-a'))).toBe(false);
  });
});

/** In-memory product + media tables, enough for the service's transactions. */
function makeDb() {
  const products = [
    { id: 'prod-a', storeId: 'store-a', isDeleted: false },
    { id: 'prod-a2', storeId: 'store-a', isDeleted: false },
  ];
  const rows: any[] = [];
  let seq = 0;
  const matches = (row: any, where: any = {}) =>
    Object.entries(where).every(([k, v]) => row[k] === v);
  const productMedia = {
    count: jest.fn(
      async ({ where }: any) => rows.filter((r) => matches(r, where)).length,
    ),
    create: jest.fn(async ({ data }: any) => {
      const row = {
        id: `m${++seq}`,
        altText: null,
        sortOrder: 0,
        isPrimary: false,
        createdAt: new Date(seq),
        ...data,
      };
      rows.push(row);
      return row;
    }),
    findFirst: jest.fn(
      async ({ where }: any) => rows.find((r) => matches(r, where)) ?? null,
    ),
    update: jest.fn(async ({ where, data }: any) => {
      const row = rows.find((r) => r.id === where.id);
      for (const [k, v] of Object.entries(data))
        if (v !== undefined) row[k] = v;
      return row;
    }),
    updateMany: jest.fn(async () => ({ count: 0 })),
    delete: jest.fn(
      async ({ where }: any) =>
        rows.splice(
          rows.findIndex((r) => r.id === where.id),
          1,
        )[0],
    ),
  };
  const db: any = {
    productMedia,
    product: {
      findFirst: jest.fn(
        async ({ where }: any) =>
          products.find((p) => matches(p, where)) ?? null,
      ),
    },
    $queryRaw: jest.fn(
      async (_s: TemplateStringsArray, productId: string, storeId: string) =>
        products.filter((p) => p.id === productId && p.storeId === storeId),
    ),
  };
  db.$transaction = jest.fn((cb: any) => cb(db));
  return { db, rows };
}

describe('ProductMediaService - uploaded images on products', () => {
  const setup = () => {
    const { db, rows } = makeDb();
    return { db, rows, service: new ProductMediaService(db, storageWith()) };
  };

  it('saves an uploaded image URL as product media', async () => {
    const { service, rows } = setup();
    const res = await service.create('store-a', 'prod-a', {
      url: ownUrl('store-a'),
    });
    expect(res.data.url).toBe(ownUrl('store-a'));
    expect(rows).toHaveLength(1);
  });

  it("refuses to attach another store's upload, and writes nothing", async () => {
    const { service, rows } = setup();
    await expect(
      service.create('store-a', 'prod-a', { url: ownUrl('store-b') }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.update('store-a', 'prod-a', 'missing', {
        url: ownUrl('store-b'),
      }),
    ).rejects.toThrow(BadRequestException);
    expect(rows).toHaveLength(0);
  });

  it('deletes the stored file only after the media row is gone and nothing else uses it', async () => {
    const { service } = setup();
    const a = await service.create('store-a', 'prod-a', {
      url: ownUrl('store-a', 'a.jpg'),
    });
    await service.remove('store-a', 'prod-a', a.data.id);
    expect(del).toHaveBeenCalledTimes(1);
    expect(del).toHaveBeenCalledWith(
      ownUrl('store-a', 'a.jpg'),
      expect.anything(),
    );
  });

  it('keeps a file that another product still uses', async () => {
    const { service } = setup();
    const url = ownUrl('store-a', 'shared.jpg');
    const a = await service.create('store-a', 'prod-a', { url });
    await service.create('store-a', 'prod-a2', { url });
    await service.remove('store-a', 'prod-a', a.data.id);
    expect(del).not.toHaveBeenCalled();
  });

  it('never deletes external (pre-upload) image URLs', async () => {
    const { service } = setup();
    const a = await service.create('store-a', 'prod-a', {
      url: 'https://cdn.example.com/legacy.jpg',
    });
    await service.remove('store-a', 'prod-a', a.data.id);
    expect(del).not.toHaveBeenCalled();
  });

  it('a failed delete (wrong store) leaves both the row and the file', async () => {
    const { service, rows } = setup();
    const a = await service.create('store-a', 'prod-a', {
      url: ownUrl('store-a'),
    });
    await expect(
      service.remove('store-b', 'prod-a', a.data.id),
    ).rejects.toThrow();
    expect(rows).toHaveLength(1);
    expect(del).not.toHaveBeenCalled();
  });

  it('replacing an image deletes the old file after the update, and a failed update deletes nothing', async () => {
    const { service, rows } = setup();
    const a = await service.create('store-a', 'prod-a', {
      url: ownUrl('store-a', 'old.jpg'),
    });

    // Fails inside the transaction (a product must keep its primary): old file kept.
    await expect(
      service.update('store-a', 'prod-a', a.data.id, {
        url: ownUrl('store-a', 'new.jpg'),
        isPrimary: false,
      }),
    ).rejects.toThrow(BadRequestException);
    expect(rows[0].url).toBe(ownUrl('store-a', 'old.jpg'));
    expect(del).not.toHaveBeenCalled();

    await service.update('store-a', 'prod-a', a.data.id, {
      url: ownUrl('store-a', 'new.jpg'),
    });
    expect(del).toHaveBeenCalledWith(
      ownUrl('store-a', 'old.jpg'),
      expect.anything(),
    );
  });

  it('an unrelated edit (alt text, order) never touches storage', async () => {
    const { service } = setup();
    const a = await service.create('store-a', 'prod-a', {
      url: ownUrl('store-a'),
    });
    await service.update('store-a', 'prod-a', a.data.id, {
      altText: 'Front',
      sortOrder: 3,
    });
    expect(del).not.toHaveBeenCalled();
  });

  describe('discarding an unsaved upload', () => {
    it('deletes an unused upload of this store', async () => {
      const { service } = setup();
      await service.discardUpload('store-a', { url: ownUrl('store-a') });
      expect(del).toHaveBeenCalledWith(ownUrl('store-a'), expect.anything());
    });

    it("rejects another store's upload or an external URL", async () => {
      const { service } = setup();
      for (const url of [ownUrl('store-b'), 'https://cdn.example.com/x.jpg']) {
        await expect(service.discardUpload('store-a', { url })).rejects.toThrow(
          BadRequestException,
        );
      }
      expect(del).not.toHaveBeenCalled();
    });

    it('refuses (409) while a product uses the image', async () => {
      const { service } = setup();
      await service.create('store-a', 'prod-a', { url: ownUrl('store-a') });
      await expect(
        service.discardUpload('store-a', { url: ownUrl('store-a') }),
      ).rejects.toThrow(ConflictException);
      expect(del).not.toHaveBeenCalled();
    });
  });
});

describe('Upload API (real store guards, validation pipe and controller)', () => {
  let app: INestApplication;
  const memberships: Record<string, string> = {
    owner: 'OWNER',
    admin: 'ADMIN',
    staff: 'STAFF',
  };
  const stores: Record<string, any> = {
    'store-a': { id: 'store-a', isActive: true },
    'store-b': { id: 'store-b', isActive: true },
  };

  beforeEach(async () => {
    const prisma: any = {
      store: {
        findUnique: jest.fn(async ({ where }: any) => stores[where.id] ?? null),
      },
      // Every test user is a member of store-a only.
      storeUser: {
        findUnique: jest.fn(async ({ where }: any) => {
          const { storeId, userId } = where.storeId_userId;
          return storeId === 'store-a' && memberships[userId]
            ? { storeId, userId, storeRole: memberships[userId] }
            : null;
        }),
      },
      productMedia: { count: jest.fn(async () => 0) },
    };
    // JWT verification itself is covered elsewhere: here a missing x-user header is "no valid session".
    const jwt = {
      canActivate: (ctx: any) => {
        const req = ctx.switchToHttp().getRequest();
        const id = req.headers['x-user'];
        if (!id) throw new UnauthorizedException();
        req.user = { id, role: 'user' };
        return true;
      },
    };
    const moduleRef = await Test.createTestingModule({
      controllers: [ProductImageUploadController],
      providers: [
        ProductMediaService,
        { provide: ProductMediaStorage, useValue: storageWith() },
        { provide: PrismaService, useValue: prisma },
      ],
    })
      .overrideGuard(JwtGuard)
      .useValue(jwt)
      .compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });
  afterEach(async () => app.close());

  const post = (path: string, user?: string) => {
    const req = request(app.getHttpServer()).post(path);
    return user ? req.set('x-user', user) : req;
  };
  const uploads = '/stores/store-a/product-media/uploads';

  it('rejects an unauthenticated request (401)', async () => {
    await post(uploads).send(jpeg).expect(401);
    await post(`${uploads}/discard`)
      .send({ url: ownUrl('store-a') })
      .expect(401);
    expect(generateToken).not.toHaveBeenCalled();
  });

  it('lets an OWNER or ADMIN of the store upload', async () => {
    for (const user of ['owner', 'admin']) {
      const res = await post(uploads, user).send(jpeg).expect(201);
      expect(res.body.data.pathname).toMatch(/^stores\/store-a\/products\//);
      expect(res.body.data.clientToken).toEqual(expect.any(String));
    }
  });

  it('rejects STAFF (403) and a user who is not a member (403)', async () => {
    await post(uploads, 'staff').send(jpeg).expect(403);
    await post(uploads, 'stranger').send(jpeg).expect(403);
    await post(`${uploads}/discard`, 'staff')
      .send({ url: ownUrl('store-a') })
      .expect(403);
    expect(generateToken).not.toHaveBeenCalled();
    expect(del).not.toHaveBeenCalled();
  });

  it("rejects uploading into or discarding from a store the user doesn't belong to", async () => {
    await post('/stores/store-b/product-media/uploads', 'owner')
      .send(jpeg)
      .expect(403);
    await post('/stores/store-b/product-media/uploads/discard', 'owner')
      .send({ url: ownUrl('store-b') })
      .expect(403);
    expect(generateToken).not.toHaveBeenCalled();
    expect(del).not.toHaveBeenCalled();
  });

  it("can't discard another store's file through its own store either", async () => {
    await post(`${uploads}/discard`, 'owner')
      .send({ url: ownUrl('store-b') })
      .expect(400);
    expect(del).not.toHaveBeenCalled();
  });

  it.each([
    [
      'an unsupported type',
      { ...jpeg, contentType: 'image/svg+xml', filename: 'a.svg' },
    ],
    ['an oversized file', { ...jpeg, size: MAX_UPLOAD_BYTES + 1 }],
    ['an empty file', { ...jpeg, size: 0 }],
    ['a fractional size', { ...jpeg, size: 10.5 }],
    ['a missing file name', { contentType: 'image/png', size: 10 }],
    ['an injected storeId', { ...jpeg, storeId: 'store-b' }],
    [
      'an injected pathname',
      { ...jpeg, pathname: 'stores/store-b/products/x.jpg' },
    ],
  ])('rejects %s (400) before any token is made', async (_label, body) => {
    await post(uploads, 'owner').send(body).expect(400);
    expect(generateToken).not.toHaveBeenCalled();
  });
});
