import 'dotenv/config';
import {
  CanActivate,
  INestApplication,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHash } from 'crypto';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { PrismaService } from '../../database/prisma.service';
import {
  JwtGuard,
  StoreContextGuard,
  StoreMemberGuard,
  StoreRoleGuard,
} from '../../core/guards';
import { guestCartCookieName } from '../cart/guest-cart-cookie';
import { InventoryService } from '../inventory/inventory.service';
import { StoreService } from '../store/store.service';
import { CheckoutController } from './checkout.controller';
import { CheckoutService } from './checkout.service';
import { StoreOrderController } from './store-order.controller';
import { StoreOrderService } from './store-order.service';
import { describePostgresSuite } from '../../database/testing/postgres-tests';

const describePostgres = describePostgresSuite('RUN_PHASE11_DB_TESTS');

// Remote Postgres (db.prisma.io) + several sequential round trips per test
// regularly exceed Jest's 5s default.
jest.setTimeout(30000);

describePostgres('Phase 11 store order management - real PostgreSQL', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const slugA = `phase11-a-${suffix}`;
  const slugB = `phase11-b-${suffix}`;
  const users: Record<string, string> = {};
  let storeA: any;
  let storeB: any;
  let categoryA: any;
  let categoryB: any;
  let shirt: any;
  let cap: any;
  let mug: any;
  let foreign: any;
  let baseline: any;
  let legacyBaseline: any[] = [];
  const LEGACY_STORE_ID = 'aa5ca6a5-f2ed-4a07-8b9a-36b611500898';
  /** True when this run created the legacy store itself (a clean database, e.g. CI). */
  let createdLegacyFixture = false;

  /**
   * The legacy assertions need a store with pre-checkout ("legacy") orders:
   * no checkoutKey and no snapshots, one PENDING and one PAID, each with one
   * item that only stored `price`. Databases restored from the old dataset
   * already have it; a clean one gets this minimal copy, removed in afterAll.
   */
  async function ensureLegacyFixture() {
    if (await prisma.store.findUnique({ where: { id: LEGACY_STORE_ID } })) return;
    createdLegacyFixture = true;
    await prisma.store.create({
      data: { id: LEGACY_STORE_ID, name: `Legacy ${suffix}`, slug: `legacy-${suffix}` },
    });
    for (const orderStatus of ['PENDING', 'PAID'] as const) {
      await prisma.order.create({
        data: {
          storeId: LEGACY_STORE_ID,
          orderStatus,
          totalAmount: '120.00',
          orderItems: { create: { productName: 'Legacy item', sku: `LEGACY-${orderStatus}-${suffix}`, price: '120.00', quantity: 1 } },
        },
      });
    }
  }

  const hash = (raw: string) => createHash('sha256').update(raw).digest('hex');
  const counts = async () => ({
    orders: await prisma.order.count(),
    orderItems: await prisma.orderItem.count(),
    movements: await prisma.inventoryMovement.count(),
    payments: await prisma.payment.count(),
    customers: await prisma.customer.count(),
    carts: await prisma.cart.count(),
    stores: await prisma.store.count(),
    users: await prisma.user.count(),
    inventory: await prisma.inventory.findMany({
      select: { id: true, quantity: true },
      orderBy: { id: 'asc' },
    }),
  });
  const qty = async (variant: any) =>
    (await prisma.inventory.findUniqueOrThrow({
      where: { productVariantId: variant.id },
    })).quantity;
  const stock = async (variant: any) =>
    (await prisma.productVariant.findUniqueOrThrow({ where: { id: variant.id } }))
      .stock;
  const as = (user: string) => ({ 'x-test-user': users[user] });
  const http = () => request(app.getHttpServer());

  async function variant(store: any, category: any, name: string, quantity: number, price = '100.00') {
    const product = await prisma.product.create({
      data: {
        storeId: store.id,
        categoryId: category.id,
        name: `${name} Product`,
        slug: `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${suffix}`,
      },
    });
    await prisma.productMedia.create({
      data: { storeId: store.id, productId: product.id, url: `https://example.test/${name}.jpg`, isPrimary: true },
    });
    return prisma.productVariant.create({
      data: {
        storeId: store.id,
        productId: product.id,
        name,
        sku: `${name.replace(/[^A-Za-z0-9]/g, '').toUpperCase()}-${suffix}`,
        size: 'M',
        color: 'Blue',
        price,
        discount: '10',
        stock: quantity,
        inventory: { create: { storeId: store.id, quantity } },
      },
      include: { product: true },
    });
  }

  let cartCounter = 0;
  async function checkout(
    store: any,
    slug: string,
    items: Array<[any, number]>,
    customer: { firstName: string; lastName?: string; phone: string; email?: string },
  ) {
    const raw = `phase11-token-${suffix}-${++cartCounter}-padding-padding`;
    await prisma.cart.create({
      data: {
        storeId: store.id,
        guestTokenHash: hash(raw),
        items: { create: items.map(([v, quantity]) => ({ productVariantId: v.id, quantity })) },
      },
    });
    const response = await http()
      .post(`/storefront/${slug}/checkout`)
      .set('Cookie', `${guestCartCookieName(store.id)}=${raw}`)
      .send({
        ...customer,
        shippingAddress: {
          addressLine1: 'House 10, Street 4',
          addressLine2: 'Model Town',
          city: 'Lahore',
          stateProvince: 'Punjab',
          postalCode: '54000',
          country: 'PK',
        },
        paymentMethod: 'COD',
        checkoutKey: `phase11-key-${suffix}-${cartCounter}`,
      })
      .expect(201);
    return response.body.data;
  }

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    const inventoryService = new InventoryService(prisma);
    const storeService = new StoreService(prisma);

    const fakeJwt: CanActivate = {
      canActivate: async (ctx) => {
        const req = ctx.switchToHttp().getRequest();
        const id = req.headers['x-test-user'];
        if (!id) throw new UnauthorizedException();
        const user = await prisma.user.findUniqueOrThrow({ where: { id }, include: { role: true } });
        req.user = { id: user.id, email: user.email, roleId: user.roleId, role: user.role.name };
        return true;
      },
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [StoreOrderController, CheckoutController],
      providers: [
        { provide: PrismaService, useValue: prisma },
        { provide: StoreOrderService, useValue: new StoreOrderService(prisma, inventoryService) },
        { provide: CheckoutService, useValue: new CheckoutService(prisma, storeService, inventoryService) },
        StoreContextGuard,
        StoreMemberGuard,
        StoreRoleGuard,
      ],
    })
      .overrideGuard(JwtGuard)
      .useValue(fakeJwt)
      .compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.use(cookieParser());
    await app.init();

    baseline = await counts();
    await ensureLegacyFixture();
    legacyBaseline = await prisma.order.findMany({
      where: { storeId: LEGACY_STORE_ID },
      orderBy: { id: 'asc' },
    });

    const userRole = await prisma.role.findUniqueOrThrow({ where: { name: 'user' } });
    const adminRole = await prisma.role.findUniqueOrThrow({ where: { name: 'SuperAdmin' } });
    for (const name of ['ownerA', 'adminA', 'staffA', 'ownerB', 'superAdmin']) {
      const user = await prisma.user.create({
        data: {
          email: `phase11-${name.toLowerCase()}-${suffix}@example.test`,
          passwordHash: 'x',
          roleId: name === 'superAdmin' ? adminRole.id : userRole.id,
        },
      });
      users[name] = user.id;
    }

    storeA = await prisma.store.create({
      data: {
        name: `Phase 11 A ${suffix}`,
        slug: slugA,
        ownerId: users.ownerA,
        settings: { create: { currency: 'PKR' } },
        users: {
          create: [
            { userId: users.ownerA, storeRole: 'OWNER' },
            { userId: users.adminA, storeRole: 'ADMIN' },
            { userId: users.staffA, storeRole: 'STAFF' },
          ],
        },
      },
    });
    storeB = await prisma.store.create({
      data: {
        name: `Phase 11 B ${suffix}`,
        slug: slugB,
        ownerId: users.ownerB,
        settings: { create: { currency: 'USD' } },
        users: { create: [{ userId: users.ownerB, storeRole: 'OWNER' }] },
      },
    });
    // Platform SuperAdmin status alone no longer authorizes Store-domain
    // reads (see the "roles" describe block below) — even to inspect
    // legacy, pre-migration order data. Grant an explicit StoreUser
    // membership on the legacy store so the "H" test below can still
    // exercise that legacy-data-shape assertion; cleaned up in afterAll.
    // Guarded: LEGACY_STORE_ID is a real fixed Store id from the seeded
    // legacy dataset and isn't present in every environment this suite
    // runs against.
    const legacyStoreExists = (await prisma.store.findUnique({ where: { id: LEGACY_STORE_ID } })) !== null;
    if (legacyStoreExists) {
      await prisma.storeUser.create({
        data: { storeId: LEGACY_STORE_ID, userId: users.superAdmin, storeRole: 'OWNER' },
      });
    }
    categoryA = await prisma.category.create({ data: { storeId: storeA.id, name: `Cat A ${suffix}`, slug: `cat-a-${suffix}` } });
    categoryB = await prisma.category.create({ data: { storeId: storeB.id, name: `Cat B ${suffix}`, slug: `cat-b-${suffix}` } });
    shirt = await variant(storeA, categoryA, 'Shirt', 20, '100.00');
    cap = await variant(storeA, categoryA, 'Cap', 20, '40.00');
    mug = await variant(storeA, categoryA, 'Mug', 20, '15.00');
    foreign = await variant(storeB, categoryB, 'Foreign', 20, '25.00');
    const material = await prisma.attribute.create({ data: { storeId: storeA.id, name: `Material ${suffix}`, slug: `material-${suffix}` } });
    const cotton = await prisma.attributeValue.create({ data: { attributeId: material.id, value: 'Cotton', slug: 'cotton' } });
    await prisma.productVariantAttribute.create({ data: { productVariantId: shirt.id, attributeValueId: cotton.id } });
  }, 60000);

  afterAll(async () => {
    if (prisma && storeA && storeB) {
      await prisma.storeUser.deleteMany({
        where: { storeId: LEGACY_STORE_ID, userId: users.superAdmin },
      });
      const storeIds = [storeA.id, storeB.id];
      await prisma.order.deleteMany({ where: { storeId: { in: storeIds } } });
      await prisma.cart.deleteMany({ where: { storeId: { in: storeIds } } });
      await prisma.store.deleteMany({ where: { id: { in: storeIds } } });
      // The suite never changes legacy orders: checked before its own fixture goes.
      expect(
        await prisma.order.findMany({ where: { storeId: LEGACY_STORE_ID }, orderBy: { id: 'asc' } }),
      ).toEqual(legacyBaseline);
      if (createdLegacyFixture) {
        await prisma.order.deleteMany({ where: { storeId: LEGACY_STORE_ID } });
        await prisma.store.delete({ where: { id: LEGACY_STORE_ID } });
      }
      await prisma.user.deleteMany({ where: { id: { in: Object.values(users) } } });
      const after = await counts();
      console.log('[phase11] baseline vs after cleanup', JSON.stringify({ baseline, after }));
      expect(after).toEqual(baseline);
    }
    if (app) await app.close();
    if (prisma) await prisma.$disconnect();
  }, 60000);

  // Shared across the ordered tests below.
  let order1: any; // Ayesha, shirt x2 + cap x1
  let order2: any; // Bilal, mug x1
  let orderB: any; // store B

  it('creates scratch COD orders through the real Phase 10 checkout (inventory decreases)', async () => {
    const before = { shirt: await qty(shirt), cap: await qty(cap), mug: await qty(mug) };
    order1 = await checkout(storeA, slugA, [[shirt, 2], [cap, 1]], {
      firstName: 'Ayesha', lastName: 'Khan', phone: '03001112233', email: 'ayesha@example.test',
    });
    order2 = await checkout(storeA, slugA, [[mug, 1]], {
      firstName: 'Bilal', lastName: 'Ahmed', phone: '03214445566', email: 'bilal@example.test',
    });
    orderB = await checkout(storeB, slugB, [[foreign, 1]], {
      firstName: 'Zara', lastName: 'Foreign', phone: '03337778899', email: 'zara@example.test',
    });
    expect({ shirt: await qty(shirt), cap: await qty(cap), mug: await qty(mug) }).toEqual({
      shirt: before.shirt - 2, cap: before.cap - 1, mug: before.mug - 1,
    });
    expect(await stock(shirt)).toBe(before.shirt - 2);
  });

  describe('tenancy (A-H)', () => {
    it('A/G. Store A list contains exactly Store A guest COD orders', async () => {
      const res = await http().get(`/stores/${storeA.id}/orders`).set(as('ownerA')).expect(200);
      expect(res.body.data.map((o: any) => o.id).sort()).toEqual([order1.id, order2.id].sort());
      expect(res.body.meta.total).toBe(2);
    });

    it('B. Store B list cannot see Store A orders', async () => {
      const res = await http().get(`/stores/${storeB.id}/orders`).set(as('ownerB')).expect(200);
      expect(res.body.data.map((o: any) => o.id)).toEqual([orderB.id]);
    });

    it('C/D/E/F. Store A cannot view, update or cancel a Store B order, and gets a plain 404', async () => {
      const random = '00000000-0000-4000-8000-000000000000';
      for (const id of [orderB.id, random]) {
        const detail = await http().get(`/stores/${storeA.id}/orders/${id}`).set(as('ownerA')).expect(404);
        expect(detail.body.message).toBe('Order not found');
        const patch = await http().patch(`/stores/${storeA.id}/orders/${id}/status`).set(as('ownerA')).send({ status: 'CONFIRMED' }).expect(404);
        expect(patch.body.message).toBe('Order not found');
        const cancel = await http().post(`/stores/${storeA.id}/orders/${id}/cancel`).set(as('ownerA')).send({}).expect(404);
        expect(cancel.body.message).toBe('Order not found');
      }
      const untouched = await prisma.order.findUniqueOrThrow({ where: { id: orderB.id } });
      expect(untouched.orderStatus).toBe('PENDING');
      expect(await qty(foreign)).toBe(19);
    });

    it('a Store B owner is not a member of Store A (403) even with a valid Store A order id', async () => {
      await http().get(`/stores/${storeA.id}/orders`).set(as('ownerB')).expect(403);
      await http().get(`/stores/${storeA.id}/orders/${order1.id}`).set(as('ownerB')).expect(403);
      await http().post(`/stores/${storeA.id}/orders/${order1.id}/cancel`).set(as('ownerB')).send({}).expect(403);
    });

    it('unauthenticated requests are rejected (no public order GET)', async () => {
      await http().get(`/stores/${storeA.id}/orders`).expect(401);
      await http().get(`/stores/${storeA.id}/orders/${order1.id}`).expect(401);
    });

    it('H. legacy store-resolved orders appear in their store list with null snapshots, not invented ones', async () => {
      const res = await http().get(`/stores/${LEGACY_STORE_ID}/orders?limit=100`).set(as('superAdmin')).expect(200);
      const ids = res.body.data.map((o: any) => o.id).sort();
      expect(ids).toEqual(legacyBaseline.map((o) => o.id).sort());
      for (const row of res.body.data) {
        expect(row).toMatchObject({ isLegacy: true, orderNumber: null, currency: null, paymentMethod: null, paymentStatus: null });
        expect(row.customer).toEqual({ name: null, firstName: null, lastName: null, phone: null, email: null });
        expect(row.itemCount).toBe(1);
      }
    });
  });

  describe('roles (I-O)', () => {
    it('I/J. OWNER and ADMIN can list and view', async () => {
      for (const who of ['ownerA', 'adminA']) {
        await http().get(`/stores/${storeA.id}/orders`).set(as(who)).expect(200);
        await http().get(`/stores/${storeA.id}/orders/${order1.id}`).set(as(who)).expect(200);
      }
    });

    it('K/L. STAFF can list and view', async () => {
      await http().get(`/stores/${storeA.id}/orders`).set(as('staffA')).expect(200);
      await http().get(`/stores/${storeA.id}/orders/${order1.id}`).set(as('staffA')).expect(200);
    });

    it('M/N. STAFF cannot update status or cancel, and nothing changes', async () => {
      const movementsBefore = await prisma.inventoryMovement.count({ where: { storeId: storeA.id } });
      await http().patch(`/stores/${storeA.id}/orders/${order1.id}/status`).set(as('staffA')).send({ status: 'CONFIRMED' }).expect(403);
      await http().post(`/stores/${storeA.id}/orders/${order1.id}/cancel`).set(as('staffA')).send({}).expect(403);
      expect((await prisma.order.findUniqueOrThrow({ where: { id: order1.id } })).orderStatus).toBe('PENDING');
      expect(await prisma.inventoryMovement.count({ where: { storeId: storeA.id } })).toBe(movementsBefore);
    });

    it('O. Platform SuperAdmin without a StoreUser row on Store A is denied — no implicit bypass', async () => {
      expect(
        await prisma.storeUser.count({ where: { userId: users.superAdmin, storeId: storeA.id } }),
      ).toBe(0);
      await http().get(`/stores/${storeA.id}/orders`).set(as('superAdmin')).expect(403);
      await http().get(`/stores/${storeA.id}/orders/${order1.id}`).set(as('superAdmin')).expect(403);
      await http()
        .patch(`/stores/${storeA.id}/orders/${order1.id}/status`)
        .set(as('superAdmin'))
        .send({ status: 'CONFIRMED' })
        .expect(403);
      await http()
        .post(`/stores/${storeA.id}/orders/${order1.id}/cancel`)
        .set(as('superAdmin'))
        .send({})
        .expect(403);
    });

    it('O2. The same Platform SuperAdmin, once given a real StoreUser(Store A, OWNER) row, is authorized like any OWNER — and still cannot touch Store B', async () => {
      await prisma.storeUser.create({
        data: { storeId: storeA.id, userId: users.superAdmin, storeRole: 'OWNER' },
      });
      try {
        await http().get(`/stores/${storeA.id}/orders`).set(as('superAdmin')).expect(200);
        await http().get(`/stores/${storeA.id}/orders/${order1.id}`).set(as('superAdmin')).expect(200);
        await http().get(`/stores/${storeB.id}/orders`).set(as('superAdmin')).expect(403);
      } finally {
        await prisma.storeUser.deleteMany({
          where: { storeId: storeA.id, userId: users.superAdmin },
        });
      }
    });
  });

  describe('list, search, filters (P-AB)', () => {
    it('P/R/S. paginates newest-first with an accurate store total', async () => {
      const p1 = await http().get(`/stores/${storeA.id}/orders?limit=1&page=1`).set(as('ownerA')).expect(200);
      const p2 = await http().get(`/stores/${storeA.id}/orders?limit=1&page=2`).set(as('ownerA')).expect(200);
      const p3 = await http().get(`/stores/${storeA.id}/orders?limit=1&page=3`).set(as('ownerA')).expect(200);
      expect(p1.body.meta).toEqual({ total: 2, page: 1, limit: 1, totalPages: 2 });
      expect(p1.body.data[0].id).toBe(order2.id);
      expect(p2.body.data[0].id).toBe(order1.id);
      expect(p3.body.data).toEqual([]);
      expect(p3.body.meta.total).toBe(2);
    });

    it('Q. rejects limit above 100', async () => {
      await http().get(`/stores/${storeA.id}/orders?limit=101`).set(as('ownerA')).expect(400);
    });

    it('returns a complete list row without per-order follow-up calls', async () => {
      const res = await http().get(`/stores/${storeA.id}/orders?search=${order1.orderNumber}`).set(as('ownerA')).expect(200);
      expect(res.body.data).toEqual([
        {
          id: order1.id,
          orderNumber: order1.orderNumber,
          status: 'PENDING',
          // Placed through storefront checkout; no staff note.
          source: 'WEBSITE',
          note: null,
          paymentMethod: 'COD',
          paymentStatus: 'UNPAID',
          customer: { name: 'Ayesha Khan', firstName: 'Ayesha', lastName: 'Khan', phone: '+923001112233', email: 'ayesha@example.test' },
          currency: 'PKR',
          total: '216.00',
          isLegacy: false,
          itemCount: 2,
          totalQuantity: 3,
          // Ordinary COD order: not a pre-booking, no advance payment.
          preorderShipsFrom: null,
          advancePayment: null,
          createdAt: expect.any(String),
          updatedAt: expect.any(String),
        },
      ]);
    });

    const ids = async (qs: string, store = storeA, who = 'ownerA') =>
      (await http().get(`/stores/${store.id}/orders?${qs}`).set(as(who)).expect(200)).body.data.map((o: any) => o.id);

    it('T/AB. order number: exact, partial and case-insensitive; never crosses stores', async () => {
      expect(await ids(`search=${order1.orderNumber}`)).toEqual([order1.id]);
      expect(await ids(`search=${order1.orderNumber.slice(-6).toLowerCase()}`)).toEqual([order1.id]);
      expect(await ids(`search=${orderB.orderNumber}`)).toEqual([]);
      expect(await ids('search=Zara')).toEqual([]);
    });

    it('U/V/W. customer name, phone (E.164 and local form) and email snapshots', async () => {
      expect(await ids('search=ayesha')).toEqual([order1.id]);
      expect(await ids('search=Ayesha%20Khan')).toEqual([order1.id]);
      expect(await ids('search=Ayesha%20Ahmed')).toEqual([]);
      expect(await ids('search=%2B923214445566')).toEqual([order2.id]);
      expect(await ids('search=0321-4445566')).toEqual([order2.id]);
      expect(await ids('search=bilal%40example')).toEqual([order2.id]);
      expect(await ids('search=%25')).toEqual([]);
      expect(await ids('search=_')).toEqual([]);
    });

    it('X/Y/Z. status, paymentMethod and paymentStatus filters', async () => {
      expect((await ids('status=PENDING')).sort()).toEqual([order1.id, order2.id].sort());
      expect(await ids('status=SHIPPED')).toEqual([]);
      expect((await ids('paymentMethod=COD')).length).toBe(2);
      expect((await ids('paymentStatus=UNPAID')).length).toBe(2);
      expect(await ids('paymentStatus=PAID')).toEqual([]);
    });

    it('AA. date filters use UTC createdAt with inclusive bounds', async () => {
      const today = new Date().toISOString().slice(0, 10);
      const created = new Date((await prisma.order.findUniqueOrThrow({ where: { id: order1.id } })).createdAt);
      expect((await ids(`dateFrom=${today}&dateTo=${today}`)).length).toBe(2);
      expect(await ids('dateTo=2000-01-01')).toEqual([]);
      expect(await ids('dateFrom=2999-01-01')).toEqual([]);
      const exact = encodeURIComponent(created.toISOString());
      expect(await ids(`dateFrom=${exact}&dateTo=${exact}`)).toEqual([order1.id]);
      await http().get(`/stores/${storeA.id}/orders?dateFrom=2026-09-30&dateTo=2026-09-01`).set(as('ownerA')).expect(400);
    });

    it('customerId filter is store-scoped and silent for foreign customers', async () => {
      const customerA = (await prisma.order.findUniqueOrThrow({ where: { id: order1.id } })).customerId!;
      const customerB = (await prisma.order.findUniqueOrThrow({ where: { id: orderB.id } })).customerId!;
      expect(await ids(`customerId=${customerA}`)).toEqual([order1.id]);
      expect(await ids(`customerId=${customerB}`)).toEqual([]);
    });
  });

  describe('detail snapshots (AC-AN)', () => {
    let original: any;

    it('AC-AK. returns customer, address, item and money snapshots', async () => {
      const res = await http().get(`/stores/${storeA.id}/orders/${order1.id}`).set(as('staffA')).expect(200);
      original = res.body.data;
      expect(original).toMatchObject({
        id: order1.id,
        orderNumber: order1.orderNumber,
        status: 'PENDING',
        paymentMethod: 'COD',
        paymentStatus: 'UNPAID',
        currency: 'PKR',
        customerId: expect.any(String),
        customer: { firstName: 'Ayesha', lastName: 'Khan', phone: '+923001112233', email: 'ayesha@example.test' },
        shippingAddress: {
          addressLine1: 'House 10, Street 4', addressLine2: 'Model Town', city: 'Lahore',
          stateProvince: 'Punjab', postalCode: '54000', country: 'PK',
        },
        totals: { subtotal: '240.00', discountAmount: '24.00', shippingAmount: '0.00', total: '216.00' },
        cancellationReason: null,
        cancelledAt: null,
        allowedTransitions: ['CONFIRMED'],
        canCancel: true,
      });
      expect(original.items).toEqual([
        {
          id: expect.any(String), productVariantId: shirt.id, productName: 'Shirt Product', variantName: 'Shirt',
          sku: shirt.sku, attributes: expect.arrayContaining([{ name: `Material ${suffix}`, value: 'Cotton' }, { name: 'Size', value: 'M' }]),
          imageUrl: 'https://example.test/Shirt.jpg', baseUnitPrice: '100.00', discountPercent: '10',
          discountAmount: '10.00', effectiveUnitPrice: '90.00', quantity: 2, lineTotal: '180.00',
        },
        {
          id: expect.any(String), productVariantId: cap.id, productName: 'Cap Product', variantName: 'Cap',
          sku: cap.sku, attributes: expect.any(Array), imageUrl: 'https://example.test/Cap.jpg',
          baseUnitPrice: '40.00', discountPercent: '10', discountAmount: '4.00', effectiveUnitPrice: '36.00',
          quantity: 1, lineTotal: '36.00',
        },
      ]);
      expect(JSON.stringify(original)).not.toMatch(/checkoutKey|PayloadHash|Fingerprint|guestCartTokenHash/);
    });

    it('AL/AM/AN. product, variant, media, attribute and customer changes (and product soft-delete) do not change it', async () => {
      await prisma.product.update({ where: { id: shirt.productId }, data: { name: 'Renamed', isDeleted: true } });
      await prisma.productVariant.update({ where: { id: shirt.id }, data: { name: 'X', price: '999', discount: '50', sku: `CHANGED-${suffix}` } });
      await prisma.productMedia.deleteMany({ where: { productId: shirt.productId } });
      await prisma.productVariantAttribute.deleteMany({ where: { productVariantId: shirt.id } });
      await prisma.customer.update({
        where: { id: original.customerId },
        data: { firstName: 'Changed', lastName: 'Name', email: 'changed@example.test', phone: '+920000000000', phoneNormalized: '+920000000000' },
      });
      await prisma.customerAddress.updateMany({ where: { customerId: original.customerId }, data: { city: 'Karachi' } });

      const res = await http().get(`/stores/${storeA.id}/orders/${order1.id}`).set(as('ownerA')).expect(200);
      expect(res.body.data).toEqual(original);
      expect(await ids2(`search=Ayesha`)).toEqual([order1.id]);
      expect(await ids2(`search=Changed`)).toEqual([]);
    });

    const ids2 = async (qs: string) =>
      (await http().get(`/stores/${storeA.id}/orders?${qs}`).set(as('ownerA')).expect(200)).body.data.map((o: any) => o.id);

    it('AN. a hard-deleted variant keeps the order viewable but cannot be restocked', async () => {
      const temp = await variant(storeA, categoryA, 'Temporary', 5);
      const order = await checkout(storeA, slugA, [[temp, 1]], { firstName: 'Temp', phone: '03005550000' });
      await prisma.productVariant.delete({ where: { id: temp.id } });
      await prisma.product.delete({ where: { id: temp.productId } });

      const res = await http().get(`/stores/${storeA.id}/orders/${order.id}`).set(as('ownerA')).expect(200);
      expect(res.body.data.items[0]).toMatchObject({ productVariantId: null, productName: 'Temporary Product', sku: temp.sku });
      expect(res.body.data.canCancel).toBe(false);
      await http().post(`/stores/${storeA.id}/orders/${order.id}/cancel`).set(as('ownerA')).send({}).expect(409);
      expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).orderStatus).toBe('PENDING');
    });
  });

  describe('status lifecycle and payment separation (AO-AT, BE-BH)', () => {
    const patch = (id: string, status: unknown, who = 'ownerA') =>
      http().patch(`/stores/${storeA.id}/orders/${id}/status`).set(as(who)).send({ status });

    it('walks the full forward lifecycle; COD stays UNPAID throughout, including DELIVERED', async () => {
      const paymentsBefore = await prisma.payment.count();
      const steps = ['CONFIRMED', 'PROCESSING', 'PACKED', 'SHIPPED', 'DELIVERED'];
      for (const [index, status] of steps.entries()) {
        const res = await patch(order2.id, status, index % 2 ? 'adminA' : 'ownerA').expect(200);
        expect(res.body.message).toBe('Order status updated successfully');
        expect(res.body.data).toMatchObject({ id: order2.id, status, paymentStatus: 'UNPAID', paymentMethod: 'COD', total: '13.50' });
        if (status === 'SHIPPED') {
          expect((await patch(order2.id, 'PENDING').expect(400)).body.message[0]).toMatch(/status must be one of/);
          expect((await patch(order2.id, 'CONFIRMED').expect(409)).body.message).toBe('Cannot change order status from SHIPPED to CONFIRMED');
          await http().post(`/stores/${storeA.id}/orders/${order2.id}/cancel`).set(as('ownerA')).send({}).expect(409);
        }
      }
      expect(await prisma.payment.count()).toBe(paymentsBefore);
    });

    it('AP/AT. DELIVERED is terminal', async () => {
      expect((await patch(order2.id, 'PROCESSING').expect(409)).body.message).toBe('Cannot change order status from DELIVERED to PROCESSING');
      await http().post(`/stores/${storeA.id}/orders/${order2.id}/cancel`).set(as('ownerA')).send({}).expect(409);
    });

    it('AS. same status is an explicit no-op returning the unchanged order', async () => {
      const before = await prisma.order.findUniqueOrThrow({ where: { id: order2.id } });
      const res = await patch(order2.id, 'DELIVERED').expect(200);
      expect(res.body.message).toBe('Order status unchanged');
      expect((await prisma.order.findUniqueOrThrow({ where: { id: order2.id } })).updatedAt).toEqual(before.updatedAt);
    });

    it('AR. unknown or lowercase status values are rejected', async () => {
      await patch(order1.id, 'RETURNED').expect(400);
      await patch(order1.id, 'confirmed').expect(400);
      await patch(order1.id, 'PAID').expect(400);
    });

    it('skipping steps is not allowed (PENDING -> SHIPPED)', async () => {
      await patch(order1.id, 'SHIPPED').expect(409);
    });
  });

  describe('cancellation inventory (AU-BD)', () => {
    it('AU/AV/AW/AX/AY/BC. cancels a CONFIRMED multi-item order and restores every item exactly once', async () => {
      await http().patch(`/stores/${storeA.id}/orders/${order1.id}/status`).set(as('ownerA')).send({ status: 'CONFIRMED' }).expect(200);
      const before = { shirt: await qty(shirt), cap: await qty(cap) };
      const paymentsBefore = await prisma.payment.count();
      const res = await http()
        .post(`/stores/${storeA.id}/orders/${order1.id}/cancel`)
        .set(as('adminA'))
        .send({ reason: '  Customer requested cancellation  ' })
        .expect(200);

      expect(res.body.message).toBe('Order cancelled successfully');
      expect(res.body.data).toMatchObject({
        status: 'CANCELLED', paymentStatus: 'UNPAID', cancellationReason: 'Customer requested cancellation',
        cancelledAt: expect.any(String), allowedTransitions: [], canCancel: false,
      });
      expect({ shirt: await qty(shirt), cap: await qty(cap) }).toEqual({ shirt: before.shirt + 2, cap: before.cap + 1 });
      expect({ shirt: await stock(shirt), cap: await stock(cap) }).toEqual({ shirt: before.shirt + 2, cap: before.cap + 1 });

      const items = res.body.data.items;
      const movements = await prisma.inventoryMovement.findMany({
        where: { type: 'CANCELLATION', referenceType: 'ORDER_ITEM', referenceId: { in: items.map((i: any) => i.id) } },
        orderBy: { quantity: 'desc' },
      });
      expect(movements.map((m) => ({ q: m.quantity, delta: m.newQuantity - m.previousQuantity, by: m.createdById, key: m.idempotencyKey }))).toEqual([
        { q: 2, delta: 2, by: users.adminA, key: `ORDER_ITEM_CANCELLATION:${items[0].id}` },
        { q: 1, delta: 1, by: users.adminA, key: `ORDER_ITEM_CANCELLATION:${items[1].id}` },
      ]);
      expect(await prisma.payment.count()).toBe(paymentsBefore);
    });

    it('AZ/AQ. repeated cancellation is idempotent; the reason is immutable; CANCELLED is terminal', async () => {
      const before = { shirt: await qty(shirt), movements: await prisma.inventoryMovement.count() };
      const res = await http().post(`/stores/${storeA.id}/orders/${order1.id}/cancel`).set(as('ownerA')).send({ reason: 'different' }).expect(200);
      expect(res.body.message).toBe('Order was already cancelled');
      expect(res.body.data.cancellationReason).toBe('Customer requested cancellation');
      expect({ shirt: await qty(shirt), movements: await prisma.inventoryMovement.count() }).toEqual(before);
      expect((await http().patch(`/stores/${storeA.id}/orders/${order1.id}/status`).set(as('ownerA')).send({ status: 'CONFIRMED' }).expect(409)).body.message)
        .toBe('Cannot change order status from CANCELLED to CONFIRMED');
    });

    it('BA. concurrent cancellations restore stock exactly once', async () => {
      // shirt's product was soft-deleted above, so it can no longer be checked out.
      const order = await checkout(storeA, slugA, [[cap, 3], [mug, 2]], { firstName: 'Race', phone: '03009990000' });
      const before = { cap: await qty(cap), mug: await qty(mug) };
      const results = await Promise.all(
        Array.from({ length: 6 }, (_, i) =>
          http().post(`/stores/${storeA.id}/orders/${order.id}/cancel`).set(as(i % 2 ? 'adminA' : 'ownerA')).send({}),
        ),
      );
      expect(results.map((r) => r.status)).toEqual(Array(6).fill(200));
      expect(results.filter((r) => r.body.message === 'Order cancelled successfully')).toHaveLength(1);
      expect({ cap: await qty(cap), mug: await qty(mug) }).toEqual({ cap: before.cap + 3, mug: before.mug + 2 });
      const detail = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { orderItems: true } });
      expect(detail.orderStatus).toBe('CANCELLED');
      expect(
        await prisma.inventoryMovement.count({
          where: { type: 'CANCELLATION', referenceId: { in: detail.orderItems.map((i) => i.id) } },
        }),
      ).toBe(2);
    });

    it('BB. a failed restoration rolls back the status change and every other item', async () => {
      const order = await checkout(storeA, slugA, [[cap, 1], [mug, 1]], { firstName: 'Rollback', phone: '03008880000' });
      const items = await prisma.orderItem.findMany({ where: { orderId: order.id }, orderBy: { createdAt: 'asc' } });
      const mugItem = items.find((i) => i.productVariantId === mug.id)!;
      const mugInventory = await prisma.inventory.findUniqueOrThrow({ where: { productVariantId: mug.id } });
      // A pre-existing restock record for the second item makes its restoration fail mid-transaction.
      const blocker = await prisma.inventoryMovement.create({
        data: {
          storeId: storeA.id, inventoryId: mugInventory.id, type: 'ADJUSTMENT', quantity: 1,
          previousQuantity: mugInventory.quantity, newQuantity: mugInventory.quantity,
          idempotencyKey: `ORDER_ITEM_CANCELLATION:${mugItem.id}`,
        },
      });
      const before = { cap: await qty(cap), mug: await qty(mug), movements: await prisma.inventoryMovement.count() };

      await http().post(`/stores/${storeA.id}/orders/${order.id}/cancel`).set(as('ownerA')).send({ reason: 'x' }).expect(409);

      const after = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
      expect(after).toMatchObject({ orderStatus: 'PENDING', cancellationReason: null, cancelledAt: null });
      expect({ cap: await qty(cap), mug: await qty(mug), movements: await prisma.inventoryMovement.count() }).toEqual(before);

      await prisma.inventoryMovement.delete({ where: { id: blocker.id } });
      await http().post(`/stores/${storeA.id}/orders/${order.id}/cancel`).set(as('ownerA')).send({}).expect(200);
      expect({ cap: await qty(cap), mug: await qty(mug) }).toEqual({ cap: before.cap + 1, mug: before.mug + 1 });
    });

    it('PACKED orders can still be cancelled (goods have not left)', async () => {
      const order = await checkout(storeA, slugA, [[cap, 1]], { firstName: 'Packed', phone: '03007770000' });
      for (const status of ['CONFIRMED', 'PROCESSING', 'PACKED']) {
        await http().patch(`/stores/${storeA.id}/orders/${order.id}/status`).set(as('ownerA')).send({ status }).expect(200);
      }
      const before = await qty(cap);
      await http().post(`/stores/${storeA.id}/orders/${order.id}/cancel`).set(as('ownerA')).send({}).expect(200);
      expect(await qty(cap)).toBe(before + 1);
    });

    it('BD. a pre-ledger legacy order cannot be cancelled and no stock is manufactured', async () => {
      const pending = legacyBaseline.find((o) => o.orderStatus === 'PENDING')!;
      const inventoryBefore = await prisma.inventory.findMany({ where: { storeId: LEGACY_STORE_ID }, orderBy: { id: 'asc' } });
      const detail = await http().get(`/stores/${LEGACY_STORE_ID}/orders/${pending.id}`).set(as('superAdmin')).expect(200);
      expect(detail.body.data).toMatchObject({
        isLegacy: true, canCancel: false, allowedTransitions: ['CONFIRMED'],
        totals: { subtotal: null, discountAmount: null, shippingAmount: null, total: expect.any(String) },
        shippingAddress: { addressLine1: null, city: null, country: null },
      });
      expect(detail.body.data.items[0]).toMatchObject({
        baseUnitPrice: '120.00', discountAmount: null, effectiveUnitPrice: null, lineTotal: null, imageUrl: null, attributes: null,
      });

      const res = await http().post(`/stores/${LEGACY_STORE_ID}/orders/${pending.id}/cancel`).set(as('superAdmin')).send({}).expect(409);
      expect(res.body.message).toMatch(/not recorded in the inventory ledger/);
      expect(await prisma.inventory.findMany({ where: { storeId: LEGACY_STORE_ID }, orderBy: { id: 'asc' } })).toEqual(inventoryBefore);

      const paid = legacyBaseline.find((o) => o.orderStatus === 'PAID')!;
      const paidRes = await http().post(`/stores/${LEGACY_STORE_ID}/orders/${paid.id}/cancel`).set(as('superAdmin')).send({}).expect(409);
      expect(paidRes.body.message).toMatch(/requires a refund/);
    });
  });

  describe('manual orders entered by staff (WhatsApp / phone / in-store)', () => {
    let keyCounter = 0;
    const body = (items: Array<[any, number]>, extra: Record<string, unknown> = {}) => ({
      source: 'WHATSAPP',
      orderKey: `manual-${suffix}-${++keyCounter}`,
      firstName: 'Sana',
      lastName: 'Malik',
      phone: '0345 9990011',
      shippingAddress: { addressLine1: 'Flat 3, Gulberg III', city: 'Lahore', country: 'PK' },
      note: 'Deliver after 5pm',
      items: items.map(([v, quantity]) => ({ productVariantId: v.id, quantity })),
      ...extra,
    });
    const create = (user: string, payload: any) =>
      http().post(`/stores/${storeA.id}/orders`).set(as(user)).send(payload);

    let manual: any;
    // Own variants: earlier tests reprice and soft-delete the shared ones.
    let plate: any;
    let bowl: any;
    let cup: any;
    beforeAll(async () => {
      plate = await variant(storeA, categoryA, 'Plate', 20, '100.00');
      bowl = await variant(storeA, categoryA, 'Bowl', 20, '40.00');
      cup = await variant(storeA, categoryA, 'Cup', 20, '15.00');
    });

    it('OWNER records a WhatsApp order: server prices, stock taken in the ledger, PENDING COD', async () => {
      const before = { plate: await qty(plate), bowl: await qty(bowl) };
      const res = await create('ownerA', body([[plate, 2], [bowl, 1]])).expect(201);
      manual = res.body.data;
      expect(manual).toMatchObject({
        source: 'WHATSAPP',
        note: 'Deliver after 5pm',
        status: 'PENDING',
        paymentMethod: 'COD',
        paymentStatus: 'UNPAID',
        currency: 'PKR',
        isLegacy: false,
        customer: { name: 'Sana Malik', phone: '+923459990011' },
        // plate 100 - 10% = 90 x2, bowl 40 - 10% = 36 x1
        totals: { subtotal: '240.00', discountAmount: '24.00', total: '216.00' },
      });
      expect(manual.items.map((i: any) => [i.sku, i.quantity, i.effectiveUnitPrice])).toEqual([
        [plate.sku, 2, '90.00'],
        [bowl.sku, 1, '36.00'],
      ]);
      expect({ plate: await qty(plate), bowl: await qty(bowl) }).toEqual({ plate: before.plate - 2, bowl: before.bowl - 1 });
      const movements = await prisma.inventoryMovement.findMany({
        where: { referenceType: 'ORDER_ITEM', referenceId: { in: manual.items.map((i: any) => i.id) } },
      });
      expect(movements).toHaveLength(2);
      for (const m of movements) {
        expect(m).toMatchObject({ type: 'SALE', reason: 'WhatsApp order entered by staff', createdById: users.ownerA });
      }
      const row = await prisma.order.findUniqueOrThrow({ where: { id: manual.id } });
      expect(row.createdById).toBe(users.ownerA);
      expect(row.guestCartTokenHash).toBeNull();
    });

    it('a retried submit (same orderKey) returns the same order and takes no more stock; changed details are a conflict', async () => {
      const payload = body([[cup, 1]]);
      const first = await create('adminA', payload).expect(201);
      const after = await qty(cup);
      const again = await create('adminA', payload).expect(200);
      expect(again.body.data.id).toBe(first.body.data.id);
      expect(await qty(cup)).toBe(after);
      await create('adminA', { ...payload, items: [{ productVariantId: cup.id, quantity: 2 }] }).expect(409);
      expect(await qty(cup)).toBe(after);
    });

    it('two simultaneous submits with one orderKey create exactly one order', async () => {
      const payload = body([[bowl, 1]]);
      const before = await qty(bowl);
      const results = await Promise.all([create('ownerA', payload), create('ownerA', payload)]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 201]);
      expect(new Set(results.map((r) => r.body.data.id)).size).toBe(1);
      expect(await qty(bowl)).toBe(before - 1);
    });

    it('STAFF cannot create orders, and nothing is written', async () => {
      const before = await counts();
      await create('staffA', body([[cup, 1]])).expect(403);
      expect(await counts()).toEqual(before);
    });

    it('refuses more than the available stock and changes nothing', async () => {
      const before = await counts();
      const res = await create('ownerA', body([[cup, (await qty(cup)) + 1]])).expect(400);
      expect(res.body.message).toMatch(/Insufficient stock/);
      expect(await counts()).toEqual(before);
    });

    it("another store's variant, a deleted product or a repeated line is refused", async () => {
      const before = await counts();
      const foreignRes = await create('ownerA', body([[foreign, 1]])).expect(400);
      expect(foreignRes.body.message).toMatch(/unavailable product/);
      await create('ownerA', body([[cup, 1], [cup, 1]])).expect(400);
      await prisma.product.update({ where: { id: bowl.productId }, data: { isDeleted: true } });
      try {
        await create('ownerA', body([[bowl, 1]])).expect(400);
      } finally {
        await prisma.product.update({ where: { id: bowl.productId }, data: { isDeleted: false } });
      }
      expect(await counts()).toEqual(before);
    });

    it('an advance staff already received is stored as verified; more than the total or a reused transaction ID is refused', async () => {
      const ok = await create('ownerA', body([[plate, 1]], {
        source: 'PHONE',
        advancePayment: { method: 'JAZZCASH', reference: `jc-${suffix}`.slice(0, 40), amount: 50 },
      })).expect(201);
      expect(ok.body.data).toMatchObject({
        source: 'PHONE',
        advancePayment: { status: 'VERIFIED', method: 'JAZZCASH', amount: '50.00' },
      });
      const before = await counts();
      await create('ownerA', body([[plate, 1]], { advancePayment: { method: 'JAZZCASH', reference: `big-${suffix}`.slice(0, 40), amount: 91 } })).expect(400);
      await create('ownerA', body([[plate, 1]], { advancePayment: { method: 'EASYPAISA', reference: `jc-${suffix}`.slice(0, 40), amount: 10 } })).expect(409);
      expect(await counts()).toEqual(before);
    });

    it('the list can be filtered by source; checkout orders are WEBSITE', async () => {
      const whatsapp = await http().get(`/stores/${storeA.id}/orders?source=WHATSAPP&limit=100`).set(as('staffA')).expect(200);
      expect(whatsapp.body.data.length).toBeGreaterThan(0);
      expect(whatsapp.body.data.every((o: any) => o.source === 'WHATSAPP')).toBe(true);
      expect(whatsapp.body.data.map((o: any) => o.id)).toContain(manual.id);
      const website = await http().get(`/stores/${storeA.id}/orders?source=WEBSITE&limit=100`).set(as('staffA')).expect(200);
      expect(website.body.data.map((o: any) => o.id)).toContain(order2.id);
      expect(website.body.data.map((o: any) => o.id)).not.toContain(manual.id);
    });

    it('a manual order follows the normal lifecycle and cancelling it restores its stock', async () => {
      const before = { plate: await qty(plate), bowl: await qty(bowl) };
      await http().patch(`/stores/${storeA.id}/orders/${manual.id}/status`).set(as('ownerA')).send({ status: 'CONFIRMED' }).expect(200);
      await http().post(`/stores/${storeA.id}/orders/${manual.id}/cancel`).set(as('ownerA')).send({ reason: 'Customer changed mind on WhatsApp' }).expect(200);
      expect({ plate: await qty(plate), bowl: await qty(bowl) }).toEqual({ plate: before.plate + 2, bowl: before.bowl + 1 });
    });
  });
});
