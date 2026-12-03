import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import {
  JwtGuard,
  StoreContextGuard,
  StoreMemberGuard,
  StoreRoleGuard,
} from '../../core/guards';
import { PrismaService } from '../../database/prisma.service';
import { StoreSettingsController } from './store-settings.controller';
import { StoreSettingsService } from './store-settings.service';

const STORE = { id: 'store-a', slug: 'store-a', isActive: true };
const ROW = { storeId: 'store-a', currency: 'PKR', timezone: 'Asia/Karachi' };

async function buildApp() {
  const prisma = {
    storeSettings: {
      findUnique: jest.fn(async (): Promise<typeof ROW | null> => ROW),
      update: jest.fn(async ({ data }: any) => ({
        ...ROW,
        ...(data.currency !== undefined ? { currency: data.currency } : {}),
        ...(data.timezone !== undefined ? { timezone: data.timezone } : {}),
      })),
    },
    // Untouched no matter what: proves the request never reaches catalog/order rows.
    product: { update: jest.fn(), updateMany: jest.fn() },
    productVariant: { update: jest.fn(), updateMany: jest.fn() },
    order: { update: jest.fn() },
  };
  const allow = {
    canActivate: (ctx: any) => {
      const req = ctx.switchToHttp().getRequest();
      req.store = STORE;
      req.storeMembership = req.storeMembership ?? { storeRole: 'OWNER' };
      req.user = req.user ?? { id: 'u1', role: 'user' };
      return true;
    },
  };
  const moduleRef = await Test.createTestingModule({
    controllers: [StoreSettingsController],
    providers: [
      StoreSettingsService,
      { provide: PrismaService, useValue: prisma },
    ],
  })
    .overrideGuard(JwtGuard)
    .useValue(allow)
    .overrideGuard(StoreContextGuard)
    .useValue(allow)
    .overrideGuard(StoreMemberGuard)
    .useValue(allow)
    .overrideGuard(StoreRoleGuard)
    .useValue(allow)
    .compile();

  const app = moduleRef.createNestApplication();
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  await app.init();
  return { app, prisma };
}

describe('Store Settings API boundary (real ValidationPipe + controller + service)', () => {
  let app: INestApplication;
  let prisma: Awaited<ReturnType<typeof buildApp>>['prisma'];
  const base = '/stores/store-a/settings';

  beforeEach(async () => {
    ({ app, prisma } = await buildApp());
  });
  afterEach(async () => app.close());

  describe('GET', () => {
    it('AA. returns exactly {storeId, currency, timezone} inside {message, data}', async () => {
      const res = await request(app.getHttpServer()).get(base).expect(200);
      expect(res.body).toEqual({
        message: 'Store settings retrieved successfully',
        data: { storeId: 'store-a', currency: 'PKR', timezone: 'Asia/Karachi' },
      });
    });

    it('K. reads via the URL storeId (the fake guard resolves exactly one store for this request)', async () => {
      await request(app.getHttpServer()).get(base).expect(200);
      expect(prisma.storeSettings.findUnique).toHaveBeenCalledWith({
        where: { storeId: 'store-a' },
        select: { storeId: true, currency: true, timezone: true, preorderShipsFrom: true, advancePaymentPercent: true, advancePaymentAccounts: true },
      });
    });
  });

  describe('PATCH partial updates', () => {
    it('valid PKR is accepted as-is', async () => {
      const res = await request(app.getHttpServer())
        .patch(base)
        .send({ currency: 'PKR' })
        .expect(200);
      expect(res.body.data.currency).toBe('PKR');
    });

    it('N. valid USD is accepted', async () => {
      const res = await request(app.getHttpServer())
        .patch(base)
        .send({ currency: 'USD' })
        .expect(200);
      expect(res.body.data.currency).toBe('USD');
    });

    it('O. lowercase currency is normalized to uppercase before being persisted', async () => {
      await request(app.getHttpServer())
        .patch(base)
        .send({ currency: 'usd' })
        .expect(200);
      expect(prisma.storeSettings.update.mock.calls[0][0].data.currency).toBe(
        'USD',
      );
    });

    it('P. a malformed currency is rejected with 400 and nothing is written', async () => {
      await request(app.getHttpServer())
        .patch(base)
        .send({ currency: 'PAKISTAN' })
        .expect(400);
      expect(prisma.storeSettings.update).not.toHaveBeenCalled();
    });

    it('Q. a blank currency is rejected with 400', async () => {
      await request(app.getHttpServer())
        .patch(base)
        .send({ currency: '   ' })
        .expect(400);
      expect(prisma.storeSettings.update).not.toHaveBeenCalled();
    });

    it('R. an explicit null currency is rejected with 400 (the column is not nullable)', async () => {
      const res = await request(app.getHttpServer())
        .patch(base)
        .send({ currency: null })
        .expect(400);
      expect(JSON.stringify(res.body.message)).toMatch(/currency/i);
      expect(prisma.storeSettings.update).not.toHaveBeenCalled();
    });

    it('S. a valid Asia/Karachi timezone is accepted', async () => {
      const res = await request(app.getHttpServer())
        .patch(base)
        .send({ timezone: 'Asia/Karachi' })
        .expect(200);
      expect(res.body.data.timezone).toBe('Asia/Karachi');
    });

    it('T. a second valid IANA timezone (Europe/London) is accepted', async () => {
      const res = await request(app.getHttpServer())
        .patch(base)
        .send({ timezone: 'Europe/London' })
        .expect(200);
      expect(res.body.data.timezone).toBe('Europe/London');
    });

    it('U. an invalid timezone is rejected with 400 and nothing is written', async () => {
      await request(app.getHttpServer())
        .patch(base)
        .send({ timezone: 'Not/AZone' })
        .expect(400);
      expect(prisma.storeSettings.update).not.toHaveBeenCalled();
    });

    it('V. an explicit null timezone is rejected with 400 (the column is not nullable)', async () => {
      const res = await request(app.getHttpServer())
        .patch(base)
        .send({ timezone: null })
        .expect(400);
      expect(JSON.stringify(res.body.message)).toMatch(/timezone/i);
      expect(prisma.storeSettings.update).not.toHaveBeenCalled();
    });

    it('W. a currency-only PATCH leaves the response timezone unchanged', async () => {
      const res = await request(app.getHttpServer())
        .patch(base)
        .send({ currency: 'USD' })
        .expect(200);
      expect(res.body.data).toEqual({
        storeId: 'store-a',
        currency: 'USD',
        timezone: 'Asia/Karachi',
      });
    });

    it('X. a timezone-only PATCH leaves the response currency unchanged', async () => {
      const res = await request(app.getHttpServer())
        .patch(base)
        .send({ timezone: 'Europe/London' })
        .expect(200);
      expect(res.body.data).toEqual({
        storeId: 'store-a',
        currency: 'PKR',
        timezone: 'Europe/London',
      });
    });

    it('an empty PATCH body is a valid no-op, not a 400', async () => {
      const res = await request(app.getHttpServer())
        .patch(base)
        .send({})
        .expect(200);
      expect(res.body.data).toEqual(ROW);
    });

    it('both fields together is a single request', async () => {
      const res = await request(app.getHttpServer())
        .patch(base)
        .send({ currency: 'USD', timezone: 'Europe/London' })
        .expect(200);
      expect(res.body.data).toEqual({
        storeId: 'store-a',
        currency: 'USD',
        timezone: 'Europe/London',
      });
    });
  });

  describe('tenant scoping — storeId only from the URL', () => {
    it('L. a storeId in the PATCH body is rejected (unknown property), not silently ignored', async () => {
      const res = await request(app.getHttpServer())
        .patch(base)
        .send({ currency: 'USD', storeId: 'store-b' })
        .expect(400);
      expect(JSON.stringify(res.body.message)).toMatch(/storeId/i);
      expect(prisma.storeSettings.update).not.toHaveBeenCalled();
    });

    it('an id, createdAt or updatedAt in the body is likewise rejected', async () => {
      for (const body of [
        { id: 'x' },
        { createdAt: '2020-01-01' },
        { updatedAt: '2020-01-01' },
      ]) {
        await request(app.getHttpServer()).patch(base).send(body).expect(400);
      }
      expect(prisma.storeSettings.update).not.toHaveBeenCalled();
    });
  });

  describe('Y/Z. currency semantics: never a monetary conversion', () => {
    it('changing currency never reads or writes Product/ProductVariant/Order rows', async () => {
      await request(app.getHttpServer())
        .patch(base)
        .send({ currency: 'USD' })
        .expect(200);

      expect(prisma.product.update).not.toHaveBeenCalled();
      expect(prisma.product.updateMany).not.toHaveBeenCalled();
      expect(prisma.productVariant.update).not.toHaveBeenCalled();
      expect(prisma.productVariant.updateMany).not.toHaveBeenCalled();
      expect(prisma.order.update).not.toHaveBeenCalled();
    });
  });

  describe('AC. missing settings row', () => {
    it('GET 404s cleanly instead of fabricating a row', async () => {
      prisma.storeSettings.findUnique.mockResolvedValueOnce(null);
      await request(app.getHttpServer()).get(base).expect(404);
    });

    it('PATCH 404s before writing anything', async () => {
      prisma.storeSettings.findUnique.mockResolvedValueOnce(null);
      await request(app.getHttpServer())
        .patch(base)
        .send({ currency: 'USD' })
        .expect(404);
      expect(prisma.storeSettings.update).not.toHaveBeenCalled();
    });
  });
});
