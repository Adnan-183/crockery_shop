import 'dotenv/config';
import { Prisma } from '@prisma/client';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHash } from 'crypto';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { PrismaService } from '../../database/prisma.service';
import { CartService } from '../cart/cart.service';
import { StorefrontCartController } from '../cart/cart.controller';
import { guestCartCookieName } from '../cart/guest-cart-cookie';
import { InventoryService } from '../inventory/inventory.service';
import { StoreService } from '../store/store.service';
import { StoreStorefrontController } from '../store/store-storefront.controller';
import { CheckoutController } from './checkout.controller';
import { CheckoutService } from './checkout.service';
import { describePostgresSuite } from '../../database/testing/postgres-tests';

const describePostgres = describePostgresSuite('RUN_PHASE10_DB_TESTS');

describePostgres('Phase 10 checkout - real PostgreSQL verification', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let storeA: any;
  let storeB: any;
  let variantA: any;
  let variantSmall: any;
  let variantB: any;
  let categoryA: any;
  let categoryB: any;
  let customerB: any;
  let baseline: any;
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const slugA = `phase10-a-${suffix}`;
  const slugB = `phase10-b-${suffix}`;

  const hash = (raw: string) => createHash('sha256').update(raw).digest('hex');
  const counts = async () => ({
    orders: await prisma.order.count(),
    orderItems: await prisma.orderItem.count(),
    customers: await prisma.customer.count(),
    addresses: await prisma.customerAddress.count(),
    carts: await prisma.cart.count(),
    cartItems: await prisma.cartItem.count(),
    movements: await prisma.inventoryMovement.count(),
    payments: await prisma.payment.count(),
    users: await prisma.user.count(),
  });
  const body = (checkoutKey: string, phone = '03001234567') => ({
    firstName: 'Adnan',
    lastName: 'Moeen',
    phone,
    email: ' CHECKOUT@Example.COM ',
    shippingAddress: {
      addressLine1: 'House 10, Street 4',
      addressLine2: 'Model Town',
      city: 'Lahore',
      stateProvince: 'Punjab',
      postalCode: '54000',
      country: 'PK',
    },
    paymentMethod: 'COD',
    checkoutKey,
  });
  const cookieFrom = (response: request.Response) =>
    (response.headers['set-cookie'][0] as string).split(';')[0];

  async function createProductVariant(
    store: any,
    category: any,
    name: string,
    options: {
      price?: string;
      discount?: string;
      quantity?: number;
      reservedQuantity?: number;
      stock?: number;
      deleted?: boolean;
    } = {},
  ) {
    const product = await prisma.product.create({
      data: {
        storeId: store.id,
        categoryId: category.id,
        name: `${name} Product`,
        slug: `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${suffix}`,
        isDeleted: options.deleted ?? false,
      },
    });
    const variant = await prisma.productVariant.create({
      data: {
        storeId: store.id,
        productId: product.id,
        name,
        sku: `${name.replace(/[^A-Za-z0-9]/g, '').toUpperCase()}-${suffix}`,
        size: 'M',
        color: 'Blue',
        price: options.price ?? '10.00',
        discount: options.discount ?? '0',
        stock: options.stock ?? 999,
        inventory: {
          create: {
            storeId: store.id,
            quantity: options.quantity ?? 10,
            reservedQuantity: options.reservedQuantity ?? 0,
          },
        },
      },
      include: { inventory: true, product: true },
    });
    return variant;
  }

  async function createRawCart(
    storeId: string,
    rawToken: string,
    items: Array<{ productVariantId: string; quantity: number }>,
  ) {
    return prisma.cart.create({
      data: {
        storeId,
        guestTokenHash: hash(rawToken),
        items: { create: items },
      },
      include: { items: true },
    });
  }

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    const inventoryService = new InventoryService(prisma);
    const storeService = new StoreService(prisma);
    const cartService = new CartService(prisma, inventoryService, storeService);
    const checkoutService = new CheckoutService(
      prisma,
      storeService,
      inventoryService,
    );
    const moduleRef = await Test.createTestingModule({
      controllers: [StorefrontCartController, CheckoutController, StoreStorefrontController],
      providers: [
        { provide: CartService, useValue: cartService },
        { provide: CheckoutService, useValue: checkoutService },
        { provide: StoreService, useValue: storeService },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.use(cookieParser());
    await app.init();

    baseline = await counts();
    const owner = await prisma.user.findFirstOrThrow({
      orderBy: { createdAt: 'asc' },
    });
    storeA = await prisma.store.create({
      data: {
        name: `Phase 10 A ${suffix}`,
        slug: slugA,
        ownerId: owner.id,
        settings: { create: { currency: 'PKR', timezone: 'Asia/Karachi' } },
      },
    });
    storeB = await prisma.store.create({
      data: {
        name: `Phase 10 B ${suffix}`,
        slug: slugB,
        ownerId: owner.id,
        settings: { create: { currency: 'USD', timezone: 'UTC' } },
      },
    });
    categoryA = await prisma.category.create({
      data: {
        storeId: storeA.id,
        name: `Phase 10 A ${suffix}`,
        slug: `phase10-a-${suffix}`,
      },
    });
    categoryB = await prisma.category.create({
      data: {
        storeId: storeB.id,
        name: `Phase 10 B ${suffix}`,
        slug: `phase10-b-${suffix}`,
      },
    });
    variantA = await createProductVariant(storeA, categoryA, 'Blue M', {
      price: '1.00',
      discount: '12.5',
      quantity: 10,
      stock: 999,
    });
    await prisma.productVariant.update({
      where: { id: variantA.id },
      data: { price: '19.99' },
    });
    variantSmall = await createProductVariant(storeA, categoryA, 'Small', {
      price: '0.10',
      quantity: 10,
    });
    variantB = await createProductVariant(storeB, categoryB, 'Foreign', {
      price: '25.00',
      quantity: 10,
    });
    await prisma.productMedia.createMany({
      data: [
        {
          storeId: storeA.id,
          productId: variantA.productId,
          url: 'https://example.test/secondary.jpg',
          isPrimary: false,
          sortOrder: 0,
        },
        {
          storeId: storeA.id,
          productId: variantA.productId,
          url: 'https://example.test/primary.jpg',
          isPrimary: true,
          sortOrder: 10,
        },
      ],
    });
    const attribute = await prisma.attribute.create({
      data: {
        storeId: storeA.id,
        name: `Material ${suffix}`,
        slug: `material-${suffix}`,
      },
    });
    const value = await prisma.attributeValue.create({
      data: { attributeId: attribute.id, value: 'Cotton', slug: 'cotton' },
    });
    await prisma.productVariantAttribute.create({
      data: { productVariantId: variantA.id, attributeValueId: value.id },
    });
    customerB = await prisma.customer.create({
      data: {
        storeId: storeB.id,
        firstName: 'Existing B',
        phone: '+923001234567',
        phoneNormalized: '+923001234567',
      },
    });
  }, 30000);

  afterAll(async () => {
    if (prisma && storeA && storeB) {
      const storeIds = [storeA.id, storeB.id];
      await prisma.order.deleteMany({ where: { storeId: { in: storeIds } } });
      await prisma.cart.deleteMany({ where: { storeId: { in: storeIds } } });
      await prisma.store.deleteMany({ where: { id: { in: storeIds } } });
      expect(await counts()).toEqual(baseline);
    }
    if (app) await app.close();
    if (prisma) await prisma.$disconnect();
  }, 30000);

  it('creates a complete COD snapshot and makes retries idempotent', async () => {
    const before = await counts();
    const base = `/storefront/${slugA}`;
    const agent = request.agent(app.getHttpServer());

    await agent.post(`${base}/checkout`).send(body('no-cart-key')).expect(404);
    const addA = await agent
      .post(`${base}/cart/items`)
      .send({ productVariantId: variantA.id, quantity: 3 })
      .expect(201);
    const oldCookie = cookieFrom(addA);
    await agent
      .post(`${base}/cart/items`)
      .send({ productVariantId: variantSmall.id, quantity: 3 })
      .expect(201);

    const placed = await agent
      .post(`${base}/checkout`)
      .send(body('phase10-main-key'))
      .expect(201);
    const confirmation = placed.body.data;
    expect(confirmation).toMatchObject({
      status: 'PENDING',
      paymentMethod: 'COD',
      paymentStatus: 'UNPAID',
      currency: 'PKR',
      customer: {
        firstName: 'Adnan',
        lastName: 'Moeen',
        email: 'checkout@example.com',
        phone: '+923001234567',
      },
      shippingAddress: {
        addressLine1: 'House 10, Street 4',
        city: 'Lahore',
        country: 'PK',
      },
      subtotal: '60.27',
      discountAmount: '7.50',
      shippingAmount: '0.00',
      total: '52.77',
    });
    expect(confirmation.orderNumber).toMatch(/^ORD-\d{6}-[A-F0-9]{12}$/);
    const mainItem = confirmation.items.find(
      (item: any) => item.sku === variantA.sku,
    );
    expect(mainItem).toMatchObject({
      productName: 'Blue M Product',
      variantName: 'Blue M',
      baseUnitPrice: '19.99',
      discountPercent: '12.5',
      discountAmount: '2.50',
      effectiveUnitPrice: '17.49',
      lineTotal: '52.47',
      imageUrl: 'https://example.test/primary.jpg',
    });
    expect(mainItem.attributes).toEqual(
      expect.arrayContaining([
        { name: `Material ${suffix}`, value: 'Cotton' },
        { name: 'Size', value: 'M' },
        { name: 'Color', value: 'Blue' },
      ]),
    );
    expect(([] as string[]).concat(placed.headers['set-cookie'] ?? []).join(';')).toContain(`Path=${base}`);
    expect(JSON.stringify(confirmation)).not.toContain('guestCartTokenHash');

    const order = await prisma.order.findUniqueOrThrow({
      where: { id: confirmation.id },
      include: { orderItems: true },
    });
    expect(order.userId).toBeNull();
    expect(order.customerId).not.toBeNull();
    expect(await prisma.payment.count({ where: { orderId: order.id } })).toBe(
      0,
    );
    expect(await prisma.cart.count({ where: { storeId: storeA.id } })).toBe(0);
    expect(
      await prisma.customer.findUniqueOrThrow({
        where: { id: order.customerId! },
      }),
    ).toMatchObject({
      storeId: storeA.id,
      phoneNormalized: '+923001234567',
      email: 'checkout@example.com',
    });
    expect(
      await prisma.customerAddress.count({
        where: { customerId: order.customerId! },
      }),
    ).toBe(1);
    expect(
      await prisma.inventory.findUniqueOrThrow({
        where: { productVariantId: variantA.id },
      }),
    ).toMatchObject({ quantity: 7, reservedQuantity: 0 });
    expect(
      await prisma.productVariant.findUniqueOrThrow({
        where: { id: variantA.id },
      }),
    ).toMatchObject({ stock: 7 });
    expect(
      await prisma.inventoryMovement.count({
        where: {
          referenceType: 'ORDER_ITEM',
          referenceId: { in: order.orderItems.map((item) => item.id) },
        },
      }),
    ).toBe(2);

    await prisma.customer.update({
      where: { id: order.customerId! },
      data: { firstName: 'Changed' },
    });
    await prisma.customerAddress.updateMany({
      where: { customerId: order.customerId! },
      data: { city: 'Changed City' },
    });
    await prisma.product.update({
      where: { id: variantA.productId },
      data: { name: 'Changed Product' },
    });
    await prisma.productVariant.update({
      where: { id: variantA.id },
      data: { name: 'Changed Variant', sku: `CHANGED-${suffix}`, price: '99' },
    });
    const unchanged = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { orderItems: true },
    });
    expect(unchanged).toMatchObject({
      customerFirstName: 'Adnan',
      shippingCity: 'Lahore',
    });
    expect(unchanged.orderItems[0].productName).not.toBe('Changed Product');

    const retry = await request(app.getHttpServer())
      .post(`${base}/checkout`)
      .set('Cookie', oldCookie)
      .send(body('phase10-main-key'))
      .expect(201);
    expect(retry.body.data.id).toBe(order.id);
    await request(app.getHttpServer())
      .post(`${base}/checkout`)
      .set('Cookie', oldCookie)
      .send({ ...body('phase10-main-key'), firstName: 'Different' })
      .expect(409);

    const afterRetry = await counts();
    expect(afterRetry.orders).toBe(before.orders + 1);
    expect(afterRetry.orderItems).toBe(before.orderItems + 2);
    expect(afterRetry.movements).toBe(before.movements + 2);
    expect(afterRetry.payments).toBe(before.payments);
    expect(afterRetry.users).toBe(before.users);
  }, 30000);

  it('keeps customer and idempotency matching isolated by Store', async () => {
    const raw = 'phase10-store-b-token-phase10-store-b-token';
    await createRawCart(storeB.id, raw, [
      { productVariantId: variantB.id, quantity: 1 },
    ]);
    const response = await request(app.getHttpServer())
      .post(`/storefront/${slugB}/checkout`)
      .set('Cookie', `${guestCartCookieName(storeB.id)}=${raw}`)
      .send(body('phase10-main-key'))
      .expect(201);
    const order = await prisma.order.findUniqueOrThrow({
      where: { id: response.body.data.id },
    });
    const customer = await prisma.customer.findUniqueOrThrow({
      where: { id: order.customerId! },
    });
    expect(order.storeId).toBe(storeB.id);
    expect(order.currency).toBe('USD');
    expect(order.customerId).toBe(customerB.id);
    expect(customer.storeId).toBe(storeB.id);
    expect(
      await prisma.order.count({ where: { checkoutKey: 'phase10-main-key' } }),
    ).toBe(2);
  });

  it('rolls back unavailable multi-item checkout and preserves its cart', async () => {
    const good = await createProductVariant(
      storeA,
      categoryA,
      'Rollback Good',
      {
        quantity: 5,
      },
    );
    const bad = await createProductVariant(storeA, categoryA, 'Rollback Bad', {
      quantity: 2,
    });
    const raw = 'phase10-rollback-token-phase10-rollback';
    const cart = await createRawCart(storeA.id, raw, [
      { productVariantId: good.id, quantity: 2 },
      { productVariantId: bad.id, quantity: 2 },
    ]);
    await prisma.inventory.update({
      where: { productVariantId: bad.id },
      data: { quantity: 1 },
    });
    const before = await counts();

    const failed = await request(app.getHttpServer())
      .post(`/storefront/${slugA}/checkout`)
      .set('Cookie', `${guestCartCookieName(storeA.id)}=${raw}`)
      .send(body('phase10-rollback-key', '03111234567'))
      .expect(400);
    expect(failed.headers['set-cookie']).toBeUndefined();
    expect(
      await prisma.cart.findUnique({ where: { id: cart.id } }),
    ).not.toBeNull();
    expect(
      await prisma.inventory.findUniqueOrThrow({
        where: { productVariantId: good.id },
      }),
    ).toMatchObject({ quantity: 5 });
    expect(await counts()).toEqual(before);
  });

  it('allows exactly one concurrent checkout for final stock', async () => {
    const contested = await createProductVariant(
      storeA,
      categoryA,
      'Contested',
      { quantity: 1, stock: 1 },
    );
    const rawA = 'phase10-contest-a-token-phase10-contest-a';
    const rawB = 'phase10-contest-b-token-phase10-contest-b';
    await createRawCart(storeA.id, rawA, [
      { productVariantId: contested.id, quantity: 1 },
    ]);
    await createRawCart(storeA.id, rawB, [
      { productVariantId: contested.id, quantity: 1 },
    ]);
    const before = await counts();
    const responses = await Promise.all([
      request(app.getHttpServer())
        .post(`/storefront/${slugA}/checkout`)
        .set('Cookie', `${guestCartCookieName(storeA.id)}=${rawA}`)
        .send({
          ...body('phase10-contest-key-a', '03221234567'),
          email: 'contest-a@example.com',
        }),
      request(app.getHttpServer())
        .post(`/storefront/${slugA}/checkout`)
        .set('Cookie', `${guestCartCookieName(storeA.id)}=${rawB}`)
        .send({
          ...body('phase10-contest-key-b', '03331234567'),
          email: 'contest-b@example.com',
        }),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([
      201, 400,
    ]);
    expect(
      await prisma.inventory.findUniqueOrThrow({
        where: { productVariantId: contested.id },
      }),
    ).toMatchObject({ quantity: 0 });
    expect(
      await prisma.orderItem.count({
        where: { productVariantId: contested.id },
      }),
    ).toBe(1);
    expect((await counts()).orders).toBe(before.orders + 1);
    expect((await counts()).movements).toBe(before.movements + 1);
  }, 30000);

  it('rejects an empty, foreign, inactive, and ambiguously matched checkout', async () => {
    const emptyRaw = 'phase10-empty-token-phase10-empty-token';
    await createRawCart(storeA.id, emptyRaw, []);
    await request(app.getHttpServer())
      .post(`/storefront/${slugA}/checkout`)
      .set('Cookie', `${guestCartCookieName(storeA.id)}=${emptyRaw}`)
      .send(body('phase10-empty-key'))
      .expect(400);

    const foreignRaw = 'phase10-foreign-token-phase10-foreign';
    await createRawCart(storeB.id, foreignRaw, [
      { productVariantId: variantB.id, quantity: 1 },
    ]);
    await request(app.getHttpServer())
      .post(`/storefront/${slugA}/checkout`)
      .set('Cookie', `${guestCartCookieName(storeA.id)}=${foreignRaw}`)
      .send(body('phase10-foreign-key'))
      .expect(404);

    await prisma.store.update({
      where: { id: storeB.id },
      data: { isActive: false },
    });
    try {
      await request(app.getHttpServer())
        .post(`/storefront/${slugB}/checkout`)
        .send(body('phase10-inactive-key'))
        .expect(404);
    } finally {
      await prisma.store.update({
        where: { id: storeB.id },
        data: { isActive: true },
      });
    }

    const ambiguousPhone = '03441234567';
    await prisma.customer.createMany({
      data: [
        { storeId: storeA.id, phone: ambiguousPhone },
        { storeId: storeA.id, phone: '0344-1234567' },
      ],
    });
    const ambiguousRaw = 'phase10-ambiguous-token-phase10-ambiguous';
    const ambiguousCart = await createRawCart(storeA.id, ambiguousRaw, [
      { productVariantId: variantSmall.id, quantity: 1 },
    ]);
    await request(app.getHttpServer())
      .post(`/storefront/${slugA}/checkout`)
      .set('Cookie', `${guestCartCookieName(storeA.id)}=${ambiguousRaw}`)
      .send(body('phase10-ambiguous-key', ambiguousPhone))
      .expect(409);
    expect(
      await prisma.cart.findUnique({ where: { id: ambiguousCart.id } }),
    ).not.toBeNull();

    const deleted = await createProductVariant(
      storeA,
      categoryA,
      'Deleted At Checkout',
      { quantity: 2 },
    );
    const deletedRaw = 'phase10-deleted-token-phase10-deleted';
    const deletedCart = await createRawCart(storeA.id, deletedRaw, [
      { productVariantId: deleted.id, quantity: 1 },
    ]);
    await prisma.product.update({
      where: { id: deleted.productId },
      data: { isDeleted: true },
    });
    await request(app.getHttpServer())
      .post(`/storefront/${slugA}/checkout`)
      .set('Cookie', `${guestCartCookieName(storeA.id)}=${deletedRaw}`)
      .send(body('phase10-deleted-key', '03551234567'))
      .expect(400);
    expect(
      await prisma.cart.findUnique({ where: { id: deletedCart.id } }),
    ).not.toBeNull();

    const noInventory = await createProductVariant(
      storeA,
      categoryA,
      'Missing Inventory',
      { quantity: 2 },
    );
    const noInventoryRaw = 'phase10-no-inventory-token-phase10-no-inventory';
    const noInventoryCart = await createRawCart(storeA.id, noInventoryRaw, [
      { productVariantId: noInventory.id, quantity: 1 },
    ]);
    await prisma.inventory.delete({
      where: { productVariantId: noInventory.id },
    });
    await request(app.getHttpServer())
      .post(`/storefront/${slugA}/checkout`)
      .set('Cookie', `${guestCartCookieName(storeA.id)}=${noInventoryRaw}`)
      .send(body('phase10-no-inventory-key', '03661234567'))
      .expect(400);
    expect(
      await prisma.cart.findUnique({ where: { id: noInventoryCart.id } }),
    ).not.toBeNull();
  });

  it('marks orders placed while the store takes pre-bookings, and only then', async () => {
    const base = `/storefront/${slugA}`;
    const shipsFrom = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    const placeOrder = async (key: string, phone: string) => {
      const agent = request.agent(app.getHttpServer());
      await agent.post(`${base}/cart/items`).send({ productVariantId: variantA.id, quantity: 1 }).expect(201);
      const payload = { ...body(key, phone), email: `${key}@example.com` }; // own contact: no merchant-review match
      return (await agent.post(`${base}/checkout`).send(payload).expect(201)).body.data;
    };

    await prisma.storeSettings.update({ where: { storeId: storeA.id }, data: { preorderShipsFrom: shipsFrom } });
    try {
      const store = await request(app.getHttpServer()).get(base).expect(200);
      expect(store.body.data.preorderShipsFrom).toBe(shipsFrom.toISOString());

      const pre = await placeOrder('phase10-preorder-key', '03111234567');
      expect(pre).toMatchObject({ isPreorder: true, paymentMethod: 'COD', paymentStatus: 'UNPAID' });
      expect(new Date(pre.preorderShipsFrom).toISOString()).toBe(shipsFrom.toISOString());
      const saved = await prisma.order.findFirst({ where: { orderNumber: pre.orderNumber } });
      expect(saved).toMatchObject({ isPreorder: true, preorderShipsFrom: shipsFrom });

      // A date in the past means the store sells normally again.
      await prisma.storeSettings.update({ where: { storeId: storeA.id }, data: { preorderShipsFrom: new Date(Date.now() - 1000) } });
      expect((await request(app.getHttpServer()).get(base).expect(200)).body.data.preorderShipsFrom).toBeNull();
      const regular = await placeOrder('phase10-regular-key', '03121234567');
      expect(regular).toMatchObject({ isPreorder: false, preorderShipsFrom: null });
    } finally {
      await prisma.storeSettings.update({ where: { storeId: storeA.id }, data: { preorderShipsFrom: null } });
    }
  });

  it('requires, records and de-duplicates a manual advance payment', async () => {
    const base = `/storefront/${slugA}`;
    const accounts = [{ method: 'JAZZCASH', accountTitle: 'Phase10 Kites', accountNumber: '03001234567' }];
    const attempt = async (key: string, phone: string, advancePayment?: unknown) => {
      const agent = request.agent(app.getHttpServer());
      await agent.post(`${base}/cart/items`).send({ productVariantId: variantA.id, quantity: 1 }).expect(201);
      const payload = { ...body(key, phone), email: `${key}@example.com`, ...(advancePayment ? { advancePayment } : {}) };
      return agent.post(`${base}/checkout`).send(payload);
    };

    await prisma.storeSettings.update({ where: { storeId: storeA.id }, data: { advancePaymentPercent: 20, advancePaymentAccounts: accounts } });
    try {
      const store = (await request(app.getHttpServer()).get(base).expect(200)).body.data;
      expect(store.advancePayment).toEqual({ percent: 20, accounts: [{ ...accounts[0], bankName: null }] });

      expect((await attempt('phase10-adv-none', '03211234567')).status).toBe(400);
      expect((await attempt('phase10-adv-bank', '03221234567', { method: 'BANK_TRANSFER', reference: 'TID123456' })).status).toBe(400);

      const placed = await attempt('phase10-adv-ok', '03231234567', { method: 'JAZZCASH', reference: ' tid-998877 ' });
      expect(placed.status).toBe(201);
      const total = Number(placed.body.data.total);
      expect(placed.body.data.advancePayment).toEqual({
        status: 'SUBMITTED',
        method: 'JAZZCASH',
        amount: (Math.round(total * 20) / 100).toFixed(2),
        reference: 'TID-998877',
      });

      const reused = await attempt('phase10-adv-reuse', '03241234567', { method: 'JAZZCASH', reference: 'TID-998877' });
      expect(reused.status).toBe(409);
      expect(reused.body.message).toMatch(/already been used/);
    } finally {
      await prisma.storeSettings.update({ where: { storeId: storeA.id }, data: { advancePaymentPercent: null, advancePaymentAccounts: Prisma.DbNull } });
    }

    // With the advance switched off, sending one is refused.
    expect((await attempt('phase10-adv-off', '03251234567', { method: 'JAZZCASH', reference: 'TID445566' })).status).toBe(400);
  });
});
