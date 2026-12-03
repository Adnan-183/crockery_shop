import {
  CanActivate,
  ForbiddenException,
  INestApplication,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { StoreRole } from '@prisma/client';
import request from 'supertest';
import { STORE_ROLES_KEY } from '../../config/decorators/store-roles.decorator';
import {
  JwtGuard,
  StoreContextGuard,
  StoreMemberGuard,
  StoreRoleGuard,
} from '../../core/guards';
import { StoreOrderController } from './store-order.controller';
import { StoreOrderService } from './store-order.service';

const reflector = new Reflector();
const proto = StoreOrderController.prototype;
const reads = [proto.findAll, proto.findOne];
const writes = [proto.updateStatus, proto.cancel, proto.reviewAdvancePayment];

function canRun(handler: (...args: any[]) => any, user: any, storeRole?: StoreRole) {
  const guard = new StoreRoleGuard(reflector);
  const ctx: any = {
    getHandler: () => handler,
    switchToHttp: () => ({
      getRequest: () => ({
        user,
        storeMembership: storeRole ? { storeRole } : undefined,
      }),
    }),
  };
  try {
    return guard.canActivate(ctx);
  } catch (e) {
    if (e instanceof ForbiddenException || e instanceof UnauthorizedException) return false;
    throw e;
  }
}

describe('StoreOrderController - guards, routes & roles', () => {
  const member = { id: 'u1', role: 'user' };

  it('runs JWT, store-context and store-membership guards on every route', () => {
    expect(Reflect.getMetadata('__guards__', StoreOrderController)).toEqual([
      JwtGuard,
      StoreContextGuard,
      StoreMemberGuard,
    ]);
  });

  it('is mounted under the store-scoped path', () => {
    expect(Reflect.getMetadata('path', StoreOrderController)).toBe('stores/:storeId/orders');
  });

  it('exposes no delete, create or payment-confirmation handler', () => {
    const handlers = Object.getOwnPropertyNames(proto).filter((n) => n !== 'constructor');
    expect(handlers.sort()).toEqual(['cancel', 'findAll', 'findOne', 'reviewAdvancePayment', 'updateStatus']);
  });

  it('marks both write handlers OWNER/ADMIN only', () => {
    for (const handler of writes) {
      expect(reflector.get(STORE_ROLES_KEY, handler)).toEqual([StoreRole.OWNER, StoreRole.ADMIN]);
      expect(Reflect.getMetadata('__guards__', handler)).toEqual([StoreRoleGuard]);
    }
  });

  it('I/J. OWNER and ADMIN can read and write', () => {
    for (const role of [StoreRole.OWNER, StoreRole.ADMIN]) {
      for (const handler of [...reads, ...writes]) expect(canRun(handler, member, role)).toBe(true);
    }
  });

  it('K/L. STAFF can list and view', () => {
    for (const handler of reads) {
      expect(reflector.get(STORE_ROLES_KEY, handler)).toBeUndefined();
      expect(canRun(handler, member, StoreRole.STAFF)).toBe(true);
    }
  });

  it('M/N. STAFF cannot update status or cancel', () => {
    for (const handler of writes) expect(canRun(handler, member, StoreRole.STAFF)).toBe(false);
  });

  it('O. Platform SuperAdmin with no resolved StoreUser membership is denied — no bypass', () => {
    for (const handler of writes) {
      expect(canRun(handler, { id: 'admin', role: 'SuperAdmin' })).toBe(false);
    }
  });

  it('O2. Platform SuperAdmin who also holds a real StoreUser membership is evaluated by that role, same as any other user', () => {
    for (const handler of writes) {
      expect(canRun(handler, { id: 'admin', role: 'SuperAdmin' }, StoreRole.OWNER)).toBe(true);
    }
    for (const handler of writes) {
      expect(canRun(handler, { id: 'admin', role: 'SuperAdmin' }, StoreRole.STAFF)).toBe(false);
    }
  });
});

describe('StoreOrderController - HTTP validation boundary', () => {
  let app: INestApplication;
  const service = {
    findAll: jest.fn().mockResolvedValue({ data: [] }),
    findOne: jest.fn().mockResolvedValue({ data: {} }),
    updateStatus: jest.fn().mockResolvedValue({ data: {} }),
    cancel: jest.fn().mockResolvedValue({ data: {} }),
  };
  const allow: CanActivate = {
    canActivate: (ctx) => {
      const req = ctx.switchToHttp().getRequest();
      req.user = { id: 'user-1', role: 'user' };
      req.store = { id: 'store-a' };
      return true;
    },
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [StoreOrderController],
      providers: [{ provide: StoreOrderService, useValue: service }],
    })
      .overrideGuard(JwtGuard).useValue(allow)
      .overrideGuard(StoreContextGuard).useValue(allow)
      .overrideGuard(StoreMemberGuard).useValue(allow)
      .overrideGuard(StoreRoleGuard).useValue(allow)
      .compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
  });
  afterAll(() => app.close());
  beforeEach(() => jest.clearAllMocks());

  const http = () => request(app.getHttpServer());

  it('uses the route store, not the URL-param text, as tenant authority', async () => {
    await http().get('/stores/other-store-id/orders').expect(200);
    expect(service.findAll).toHaveBeenCalledWith('store-a', expect.any(Object));
  });

  it('P/Q. coerces page/limit and caps limit at 100', async () => {
    await http().get('/stores/s/orders?page=2&limit=100').expect(200);
    expect(service.findAll).toHaveBeenCalledWith('store-a', expect.objectContaining({ page: 2, limit: 100 }));
    for (const qs of ['limit=101', 'limit=0', 'page=0', 'page=1.5', 'limit=abc', 'page=-1']) {
      await http().get(`/stores/s/orders?${qs}`).expect(400);
    }
  });

  it('trims search and bounds its length', async () => {
    await http().get('/stores/s/orders?search=%20%20ORD-1%20%20').expect(200);
    expect(service.findAll).toHaveBeenCalledWith('store-a', expect.objectContaining({ search: 'ORD-1' }));
    await http().get(`/stores/s/orders?search=${'a'.repeat(101)}`).expect(400);
  });

  it('validates filters against the enums and rejects unknown query keys (no arbitrary sort)', async () => {
    await http().get('/stores/s/orders?status=PENDING&paymentMethod=COD&paymentStatus=UNPAID').expect(200);
    await http().get('/stores/s/orders?status=pending').expect(400);
    await http().get('/stores/s/orders?paymentStatus=SUCCESS').expect(400);
    await http().get('/stores/s/orders?sortBy=totalAmount').expect(400);
    await http().get('/stores/s/orders?storeId=x').expect(400);
    await http().get('/stores/s/orders?customerId=not-a-uuid').expect(400);
  });

  it('AA. accepts UTC dates or zoned datetimes only', async () => {
    for (const ok of ['dateFrom=2026-09-01', 'dateTo=2026-09-30', 'dateFrom=2026-09-01T10:00:00Z', 'dateTo=2026-09-01T10:00:00%2B05:00']) {
      await http().get(`/stores/s/orders?${ok}`).expect(200);
    }
    for (const bad of ['dateFrom=2026-09-01T10:00:00', 'dateFrom=2026-02-30', 'dateTo=yesterday', 'dateFrom=1726000000']) {
      await http().get(`/stores/s/orders?${bad}`).expect(400);
    }
  });

  it('status body is an explicit allow-list; nothing else may be written', async () => {
    await http().patch('/stores/s/orders/o1/status').send({ status: 'CONFIRMED' }).expect(200);
    expect(service.updateStatus).toHaveBeenCalledWith('store-a', 'o1', { status: 'CONFIRMED' });

    for (const status of ['CANCELLED', 'PAID', 'PENDING', 'RETURNED', 'confirmed', '', null, 5]) {
      await http().patch('/stores/s/orders/o1/status').send({ status }).expect(400);
    }
    for (const extra of [
      { storeId: 'b' }, { customerId: 'c' }, { orderNumber: 'X' }, { totalAmount: 1 },
      { currency: 'USD' }, { paymentStatus: 'PAID' }, { paymentMethod: 'COD' }, { createdAt: '2020-01-01' },
    ]) {
      await http().patch('/stores/s/orders/o1/status').send({ status: 'CONFIRMED', ...extra }).expect(400);
    }
    expect(service.updateStatus).toHaveBeenCalledTimes(1);
  });

  it('cancel: reason is optional, trimmed, blank becomes null, max 500; storeId in body rejected', async () => {
    await http().post('/stores/s/orders/o1/cancel').send({}).expect(200);
    expect(service.cancel).toHaveBeenLastCalledWith('store-a', 'o1', {}, 'user-1');

    await http().post('/stores/s/orders/o1/cancel').send({ reason: '  Customer asked  ' }).expect(200);
    expect(service.cancel).toHaveBeenLastCalledWith('store-a', 'o1', { reason: 'Customer asked' }, 'user-1');

    await http().post('/stores/s/orders/o1/cancel').send({ reason: '   ' }).expect(200);
    expect(service.cancel).toHaveBeenLastCalledWith('store-a', 'o1', { reason: null }, 'user-1');

    await http().post('/stores/s/orders/o1/cancel').send({ reason: 'x'.repeat(501) }).expect(400);
    await http().post('/stores/s/orders/o1/cancel').send({ reason: 5 }).expect(400);
    await http().post('/stores/s/orders/o1/cancel').send({ storeId: 'b' }).expect(400);
  });
});
