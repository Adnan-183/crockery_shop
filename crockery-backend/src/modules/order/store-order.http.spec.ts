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
import { CheckoutService } from './checkout.service';
import { StoreOrderController } from './store-order.controller';
import { StoreOrderService } from './store-order.service';

const reflector = new Reflector();
const proto = StoreOrderController.prototype;
const reads = [proto.findAll, proto.findOne];
const writes = [proto.create, proto.updateStatus, proto.cancel, proto.reviewAdvancePayment];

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

  it('exposes no delete or payment-confirmation handler; create is the staff manual-order entry', () => {
    const handlers = Object.getOwnPropertyNames(proto).filter((n) => n !== 'constructor');
    expect(handlers.sort()).toEqual(['cancel', 'create', 'findAll', 'findOne', 'reviewAdvancePayment', 'updateStatus']);
  });

  it('marks every write handler OWNER/ADMIN only', () => {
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

  it('M/N. STAFF cannot create orders, update status or cancel', () => {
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
  const checkout = {
    createManualOrder: jest.fn().mockResolvedValue({ id: 'new-order', created: true }),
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
      providers: [
        { provide: StoreOrderService, useValue: service },
        { provide: CheckoutService, useValue: checkout },
      ],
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

  describe('manual order (WhatsApp / phone / in-store)', () => {
    const variant = '550e8400-e29b-41d4-a716-446655440000';
    const valid = () => ({
      source: 'WHATSAPP',
      orderKey: 'order-key-12345',
      firstName: '  Ayesha ',
      phone: '0300 1234567',
      shippingAddress: { addressLine1: '12 Mall Road', city: 'Lahore', country: 'pk' },
      items: [{ productVariantId: variant, quantity: 2 }],
    });

    it('creates with 201, scoped to the route store and the signed-in user, and returns the order detail', async () => {
      const res = await http().post('/stores/other/orders').send(valid()).expect(201);
      expect(checkout.createManualOrder).toHaveBeenCalledWith(
        'store-a',
        expect.objectContaining({ source: 'WHATSAPP', firstName: 'Ayesha', shippingAddress: expect.objectContaining({ country: 'PK' }) }),
        'user-1',
      );
      expect(service.findOne).toHaveBeenCalledWith('store-a', 'new-order');
      expect(res.body.message).toBe('Order created successfully');
    });

    it('a replayed orderKey returns 200 with the original order', async () => {
      checkout.createManualOrder.mockResolvedValueOnce({ id: 'new-order', created: false });
      const res = await http().post('/stores/s/orders').send(valid()).expect(200);
      expect(res.body.message).toBe('Order already created');
    });

    it('only staff channels: WEBSITE and unknown sources are rejected', async () => {
      for (const source of ['WEBSITE', 'whatsapp', 'EMAIL', '', undefined]) {
        await http().post('/stores/s/orders').send({ ...valid(), source }).expect(400);
      }
      for (const source of ['WHATSAPP', 'PHONE', 'IN_STORE']) {
        await http().post('/stores/s/orders').send({ ...valid(), source }).expect(201);
      }
    });

    it('items: at least one, valid UUIDs, whole quantities 1-999', async () => {
      for (const items of [
        [], undefined, [{ productVariantId: 'nope', quantity: 1 }],
        [{ productVariantId: variant, quantity: 0 }], [{ productVariantId: variant, quantity: 1.5 }],
        [{ productVariantId: variant, quantity: 1000 }], [{ productVariantId: variant }],
      ]) {
        await http().post('/stores/s/orders').send({ ...valid(), items }).expect(400);
      }
    });

    it('the client cannot set prices, totals, status, store or payment state', async () => {
      for (const extra of [
        { totalAmount: 1 }, { storeId: 'b' }, { status: 'DELIVERED' }, { paymentStatus: 'PAID' },
        { currency: 'USD' }, { orderNumber: 'X' }, { createdById: 'someone' },
      ]) {
        await http().post('/stores/s/orders').send({ ...valid(), ...extra }).expect(400);
      }
      await http()
        .post('/stores/s/orders')
        .send({ ...valid(), items: [{ productVariantId: variant, quantity: 1, price: 1 }] })
        .expect(400);
      expect(checkout.createManualOrder).not.toHaveBeenCalled();
    });

    it('requires customer name, phone, address and an orderKey; note is bounded', async () => {
      const { firstName, ...noName } = valid();
      const { phone, ...noPhone } = valid();
      const { orderKey, ...noKey } = valid();
      void firstName; void phone; void orderKey;
      for (const body of [noName, noPhone, noKey, { ...valid(), shippingAddress: undefined }, { ...valid(), note: 'x'.repeat(1001) }]) {
        await http().post('/stores/s/orders').send(body).expect(400);
      }
    });

    it('an optional advance needs method, a transaction ID and a positive amount', async () => {
      const ok = { method: 'JAZZCASH', reference: 'abc123456', amount: 2000 };
      await http().post('/stores/s/orders').send({ ...valid(), advancePayment: ok }).expect(201);
      expect(checkout.createManualOrder).toHaveBeenLastCalledWith(
        'store-a',
        expect.objectContaining({ advancePayment: { method: 'JAZZCASH', reference: 'ABC123456', amount: 2000 } }),
        'user-1',
      );
      for (const bad of [{ ...ok, amount: 0 }, { ...ok, amount: -5 }, { ...ok, reference: 'x' }, { ...ok, method: 'CASH' }, { ...ok, status: 'VERIFIED' }]) {
        await http().post('/stores/s/orders').send({ ...valid(), advancePayment: bad }).expect(400);
      }
    });
  });

  it('source is an accepted list filter', async () => {
    await http().get('/stores/s/orders?source=WHATSAPP').expect(200);
    expect(service.findAll).toHaveBeenCalledWith('store-a', expect.objectContaining({ source: 'WHATSAPP' }));
    await http().get('/stores/s/orders?source=whatsapp').expect(400);
  });
});
