import 'dotenv/config';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHash } from 'crypto';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { PrismaService } from '../../database/prisma.service';
import { InventoryService } from '../inventory/inventory.service';
import { StoreService } from '../store/store.service';
import { StorefrontCartController } from './cart.controller';
import { CartService } from './cart.service';
import { describePostgresSuite } from '../../database/testing/postgres-tests';

const describePostgres = describePostgresSuite('RUN_PHASE9_DB_TESTS');

describePostgres('Phase 9 cart - real PostgreSQL verification', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let inventoryService: InventoryService;
  let storeA: any;
  let storeB: any;
  let productA: any;
  let variantA: any;
  let variantNoMedia: any;
  let deletedVariant: any;
  let variantB: any;
  let inventoryA: any;
  let baseline: any;
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const slugA = `phase9-a-${suffix}`;
  const slugB = `phase9-b-${suffix}`;

  const counts = async () => ({
    stores: await prisma.store.count(),
    carts: await prisma.cart.count(),
    cartItems: await prisma.cartItem.count(),
    users: await prisma.user.count(),
    customers: await prisma.customer.count(),
    movements: await prisma.inventoryMovement.count(),
  });

  const hash = (raw: string) => createHash('sha256').update(raw).digest('hex');

  const parseCookie = (setCookie: string) => {
    const [pair] = setCookie.split(';');
    const separator = pair.indexOf('=');
    return {
      name: pair.slice(0, separator),
      value: pair.slice(separator + 1),
      header: pair,
    };
  };

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    inventoryService = new InventoryService(prisma);
    const storeService = new StoreService(prisma);
    const cartService = new CartService(prisma, inventoryService, storeService);
    const moduleRef = await Test.createTestingModule({
      controllers: [StorefrontCartController],
      providers: [{ provide: CartService, useValue: cartService }],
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
        name: `Phase 9 A ${suffix}`,
        slug: slugA,
        ownerId: owner.id,
        settings: { create: { currency: 'USD', timezone: 'UTC' } },
      },
      include: { settings: true },
    });
    storeB = await prisma.store.create({
      data: {
        name: `Phase 9 B ${suffix}`,
        slug: slugB,
        ownerId: owner.id,
        settings: { create: { currency: 'EUR', timezone: 'UTC' } },
      },
      include: { settings: true },
    });

    const categoryA = await prisma.category.create({
      data: {
        storeId: storeA.id,
        name: `Phase 9 A ${suffix}`,
        slug: `phase9-a-${suffix}`,
      },
    });
    const categoryB = await prisma.category.create({
      data: {
        storeId: storeB.id,
        name: `Phase 9 B ${suffix}`,
        slug: `phase9-b-${suffix}`,
      },
    });

    productA = await prisma.product.create({
      data: {
        storeId: storeA.id,
        categoryId: categoryA.id,
        name: 'Phase 9 Decimal Product',
        slug: `phase9-decimal-${suffix}`,
      },
    });
    variantA = await prisma.productVariant.create({
      data: {
        storeId: storeA.id,
        productId: productA.id,
        name: 'Blue / M',
        sku: `P9-A-${suffix}`,
        size: 'M',
        color: 'Blue',
        price: '19.99',
        discount: '12.5',
        stock: 999,
        inventory: {
          create: {
            storeId: storeA.id,
            quantity: 7,
            reservedQuantity: 2,
          },
        },
      },
      include: { inventory: true },
    });
    inventoryA = variantA.inventory;

    await prisma.productMedia.createMany({
      data: [
        {
          storeId: storeA.id,
          productId: productA.id,
          url: 'https://example.test/non-primary.jpg',
          isPrimary: false,
          sortOrder: 0,
        },
        {
          storeId: storeA.id,
          productId: productA.id,
          url: 'https://example.test/primary.jpg',
          altText: 'Primary',
          isPrimary: true,
          sortOrder: 10,
        },
      ],
    });
    const attribute = await prisma.attribute.create({
      data: {
        storeId: storeA.id,
        name: `Color ${suffix}`,
        slug: `color-${suffix}`,
      },
    });
    const attributeValue = await prisma.attributeValue.create({
      data: {
        attributeId: attribute.id,
        value: 'Blue',
        slug: 'blue',
      },
    });
    await prisma.productVariantAttribute.create({
      data: {
        productVariantId: variantA.id,
        attributeValueId: attributeValue.id,
      },
    });

    const noMediaProduct = await prisma.product.create({
      data: {
        storeId: storeA.id,
        categoryId: categoryA.id,
        name: 'Phase 9 No Media',
        slug: `phase9-no-media-${suffix}`,
      },
    });
    variantNoMedia = await prisma.productVariant.create({
      data: {
        storeId: storeA.id,
        productId: noMediaProduct.id,
        name: 'Default',
        sku: `P9-NO-MEDIA-${suffix}`,
        size: 'One Size',
        price: '0.10',
        discount: '0',
        stock: 0,
        inventory: {
          create: { storeId: storeA.id, quantity: 10 },
        },
      },
    });

    const deletedProduct = await prisma.product.create({
      data: {
        storeId: storeA.id,
        categoryId: categoryA.id,
        name: 'Phase 9 Deleted',
        slug: `phase9-deleted-${suffix}`,
        isDeleted: true,
      },
    });
    deletedVariant = await prisma.productVariant.create({
      data: {
        storeId: storeA.id,
        productId: deletedProduct.id,
        name: 'Deleted',
        sku: `P9-DELETED-${suffix}`,
        size: 'M',
        price: '10',
        stock: 10,
        inventory: {
          create: { storeId: storeA.id, quantity: 10 },
        },
      },
    });

    const productB = await prisma.product.create({
      data: {
        storeId: storeB.id,
        categoryId: categoryB.id,
        name: 'Phase 9 Foreign',
        slug: `phase9-foreign-${suffix}`,
      },
    });
    variantB = await prisma.productVariant.create({
      data: {
        storeId: storeB.id,
        productId: productB.id,
        name: 'Foreign',
        sku: `P9-B-${suffix}`,
        size: 'M',
        price: '25',
        stock: 10,
        inventory: {
          create: { storeId: storeB.id, quantity: 10 },
        },
      },
    });
  }, 30000);

  afterAll(async () => {
    if (prisma && storeA && storeB) {
      await prisma.cart.deleteMany({
        where: { storeId: { in: [storeA.id, storeB.id] } },
      });
      await prisma.store.deleteMany({
        where: { id: { in: [storeA.id, storeB.id] } },
      });
      expect(await counts()).toEqual(baseline);
    }
    if (app) await app.close();
    if (prisma) await prisma.$disconnect();
  }, 30000);

  it('runs the complete guest-cart flow and preserves inventory', async () => {
    const baseA = `/storefront/${slugA}/cart`;
    const baseB = `/storefront/${slugB}/cart`;
    const agent = request.agent(app.getHttpServer());
    const before = await counts();
    const inventoryBefore = await prisma.inventory.findUniqueOrThrow({
      where: { id: inventoryA.id },
    });

    const empty = await agent.get(baseA).expect(200);
    expect(empty.body.data).toMatchObject({
      items: [],
      itemCount: 0,
      subtotal: '0',
      store: { id: storeA.id, slug: slugA, currency: 'USD' },
    });
    expect((await counts()).carts).toBe(before.carts);

    const first = await agent
      .post(`${baseA}/items`)
      .send({ productVariantId: variantA.id, quantity: 1 })
      .expect(201);
    const setCookie = first.headers['set-cookie'][0] as string;
    const guestCookie = parseCookie(setCookie);
    expect(guestCookie.name).toBe(
      `guest_cart_${storeA.id.replace(/[^A-Za-z0-9]/g, '')}`,
    );
    expect(setCookie).toContain(`Path=/storefront/${slugA}`);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');
    expect(setCookie).not.toContain('Domain=');
    expect(first.text).not.toContain(guestCookie.value);

    const dbCart = await prisma.cart.findFirstOrThrow({
      where: { storeId: storeA.id, guestTokenHash: hash(guestCookie.value) },
      include: { items: true },
    });
    expect(dbCart.guestTokenHash).toBe(hash(guestCookie.value));
    expect(dbCart.guestTokenHash).not.toBe(guestCookie.value);
    expect(dbCart.userId).toBeNull();
    expect(dbCart.customerId).toBeNull();

    const same = await agent.get(baseA).expect(200);
    expect(same.body.data.items[0]).toMatchObject({
      quantity: 1,
      availableQuantity: 5,
      variant: {
        size: 'M',
        color: 'Blue',
        attributes: [{ name: `Color ${suffix}`, value: 'Blue' }],
      },
      product: {
        image: {
          url: 'https://example.test/primary.jpg',
          altText: 'Primary',
        },
      },
      pricing: {
        baseUnitPrice: '19.99',
        discountPercent: '12.5',
        effectiveUnitPrice: '17.49125',
        lineTotal: '17.49125',
      },
    });

    await agent
      .post(`${baseA}/items`)
      .send({ productVariantId: variantA.id, quantity: 2 })
      .expect(201);
    expect(
      (await agent.get(baseA).expect(200)).body.data.items[0].quantity,
    ).toBe(3);
    await agent
      .post(`${baseA}/items`)
      .send({ productVariantId: variantA.id, quantity: 3 })
      .expect(400);
    await agent
      .patch(`${baseA}/items/${dbCart.items[0].id}`)
      .send({ quantity: 6 })
      .expect(400);
    await agent
      .patch(`${baseA}/items/${dbCart.items[0].id}`)
      .send({ quantity: 5 })
      .expect(200);

    const unchangedAfterCartWrites = await prisma.inventory.findUniqueOrThrow({
      where: { id: inventoryA.id },
    });
    expect(unchangedAfterCartWrites.quantity).toBe(inventoryBefore.quantity);
    expect(unchangedAfterCartWrites.reservedQuantity).toBe(
      inventoryBefore.reservedQuantity,
    );
    expect((await counts()).movements).toBe(before.movements);
    expect(variantA.stock).toBe(999);

    await agent
      .post(`${baseA}/items`)
      .send({ productVariantId: variantB.id, quantity: 1 })
      .expect(404);
    await agent
      .post(`${baseA}/items`)
      .send({ productVariantId: deletedVariant.id, quantity: 1 })
      .expect(404);
    expect((await agent.get(baseB).expect(200)).body.data.items).toEqual([]);
    await agent
      .patch(`${baseB}/items/${dbCart.items[0].id}`)
      .send({ quantity: 1 })
      .expect(404);
    await agent.delete(`${baseB}/items/${dbCart.items[0].id}`).expect(404);

    const addB = await agent
      .post(`${baseB}/items`)
      .send({ productVariantId: variantB.id, quantity: 1 })
      .expect(201);
    expect(parseCookie(addB.headers['set-cookie'][0]).name).not.toBe(
      guestCookie.name,
    );
    expect((await agent.get(baseA).expect(200)).body.data.itemCount).toBe(5);
    expect((await agent.get(baseB).expect(200)).body.data.itemCount).toBe(1);
    await agent.delete(baseB).expect(200);
    expect((await agent.get(baseA).expect(200)).body.data.itemCount).toBe(5);

    await agent
      .post(`${baseA}/items`)
      .send({ productVariantId: variantNoMedia.id, quantity: 3 })
      .expect(201);
    let priced = (await agent.get(baseA).expect(200)).body.data;
    expect(
      priced.items.find((item: any) => item.variant.id === variantNoMedia.id),
    ).toMatchObject({
      product: { image: null },
      pricing: { lineTotal: '0.3' },
    });
    expect(priced.subtotal).toBe('87.75625');

    await prisma.$transaction((tx) =>
      inventoryService.decreaseStock(tx, {
        storeId: storeA.id,
        productVariantId: variantA.id,
        quantity: 3,
        reason: 'Phase 9 verification',
      }),
    );
    let changed = (await agent.get(baseA).expect(200)).body.data;
    const unavailable = changed.items.find(
      (item: any) => item.variant.id === variantA.id,
    );
    expect(unavailable).toMatchObject({
      quantity: 5,
      availableQuantity: 2,
      isPurchasable: false,
      unavailableReason: 'INSUFFICIENT_STOCK',
    });
    expect(changed.subtotal).toBe('0.3');
    await prisma.$transaction((tx) =>
      inventoryService.increaseStock(tx, {
        storeId: storeA.id,
        productVariantId: variantA.id,
        quantity: 3,
        reason: 'Restore Phase 9 verification',
      }),
    );

    await prisma.product.update({
      where: { id: productA.id },
      data: { isDeleted: true },
    });
    const deleted = (await agent.get(baseA).expect(200)).body.data;
    expect(
      deleted.items.find((item: any) => item.variant.id === variantA.id),
    ).toMatchObject({
      quantity: 5,
      isPurchasable: false,
      unavailableReason: 'PRODUCT_UNAVAILABLE',
    });
    expect(deleted.subtotal).toBe('0.3');
    await agent
      .post(`${baseA}/items`)
      .send({ productVariantId: variantA.id, quantity: 1 })
      .expect(404);
    await prisma.product.update({
      where: { id: productA.id },
      data: { isDeleted: false },
    });

    const otherRaw = 'phase9-other-cart-token-phase9-other-cart';
    const otherCart = await prisma.cart.create({
      data: { storeId: storeA.id, guestTokenHash: hash(otherRaw) },
    });
    const otherItem = await prisma.cartItem.create({
      data: {
        cartId: otherCart.id,
        productVariantId: variantNoMedia.id,
        quantity: 1,
      },
    });
    await agent.delete(`${baseA}/items/${otherItem.id}`).expect(404);

    const mainNoMedia = priced.items.find(
      (item: any) => item.variant.id === variantNoMedia.id,
    );
    await agent.delete(`${baseA}/items/${mainNoMedia.id}`).expect(200);
    await agent
      .post(`${baseA}/items`)
      .send({ productVariantId: variantNoMedia.id, quantity: 1 })
      .expect(201);

    const malformed = await request(app.getHttpServer())
      .get(baseA)
      .set('Cookie', `${guestCookie.name}=not valid!`)
      .expect(200);
    expect(malformed.body.data.items).toEqual([]);
    expect(malformed.headers['set-cookie'][0]).toContain(
      `${guestCookie.name}=`,
    );
    const unknownRaw = 'phase9-unknown-token-phase9-unknown-token';
    expect(
      (
        await request(app.getHttpServer())
          .get(baseA)
          .set('Cookie', `${guestCookie.name}=${unknownRaw}`)
          .expect(200)
      ).body.data.items,
    ).toEqual([]);
    const stalePost = await request(app.getHttpServer())
      .post(`${baseA}/items`)
      .set('Cookie', `${guestCookie.name}=${unknownRaw}`)
      .send({ productVariantId: variantNoMedia.id, quantity: 1 })
      .expect(201);
    expect(parseCookie(stalePost.headers['set-cookie'][0]).value).not.toBe(
      unknownRaw,
    );

    await agent.delete(baseA).expect(200);
    expect((await agent.get(baseA).expect(200)).body.data.items).toEqual([]);

    const after = await counts();
    expect(after.users).toBe(before.users);
    expect(after.customers).toBe(before.customers);
    expect(after.movements).toBe(before.movements + 2);
  }, 30000);

  it('serializes concurrent adds and documents concurrent first-request carts', async () => {
    const baseA = `/storefront/${slugA}/cart`;
    const cookieName = `guest_cart_${storeA.id.replace(/[^A-Za-z0-9]/g, '')}`;
    const raw = 'phase9-concurrency-token-phase9-concurrency';
    const cart = await prisma.cart.create({
      data: { storeId: storeA.id, guestTokenHash: hash(raw) },
    });
    const cookie = `${cookieName}=${raw}`;

    const firstAdds = await Promise.all(
      [1, 1].map((quantity) =>
        request(app.getHttpServer())
          .post(`${baseA}/items`)
          .set('Cookie', cookie)
          .send({ productVariantId: variantNoMedia.id, quantity }),
      ),
    );
    expect(firstAdds.map((response) => response.status)).toEqual([201, 201]);
    expect(
      await prisma.cartItem.count({
        where: { cartId: cart.id, productVariantId: variantNoMedia.id },
      }),
    ).toBe(1);
    expect(
      await prisma.cartItem.findFirstOrThrow({
        where: { cartId: cart.id, productVariantId: variantNoMedia.id },
      }),
    ).toMatchObject({ quantity: 2 });

    const laterAdds = await Promise.all(
      [1, 1, 1].map((quantity) =>
        request(app.getHttpServer())
          .post(`${baseA}/items`)
          .set('Cookie', cookie)
          .send({ productVariantId: variantNoMedia.id, quantity }),
      ),
    );
    expect(laterAdds.map((response) => response.status)).toEqual([
      201, 201, 201,
    ]);
    expect(
      await prisma.cartItem.findFirstOrThrow({
        where: { cartId: cart.id, productVariantId: variantNoMedia.id },
      }),
    ).toMatchObject({ quantity: 5 });

    const cartsBefore = await prisma.cart.count({
      where: { storeId: storeA.id },
    });
    const independent = await Promise.all(
      [1, 1].map((quantity) =>
        request(app.getHttpServer())
          .post(`${baseA}/items`)
          .send({ productVariantId: variantNoMedia.id, quantity }),
      ),
    );
    expect(independent.map((response) => response.status)).toEqual([201, 201]);
    expect(await prisma.cart.count({ where: { storeId: storeA.id } })).toBe(
      cartsBefore + 2,
    );
    expect(parseCookie(independent[0].headers['set-cookie'][0]).value).not.toBe(
      parseCookie(independent[1].headers['set-cookie'][0]).value,
    );

    const inventory = await prisma.inventory.findUniqueOrThrow({
      where: { id: inventoryA.id },
    });
    expect(inventory).toMatchObject({ quantity: 7, reservedQuantity: 2 });
  }, 30000);

  it('rejects inactive stores without leaking cart state', async () => {
    await prisma.store.update({
      where: { id: storeB.id },
      data: { isActive: false },
    });
    try {
      await request(app.getHttpServer())
        .get(`/storefront/${slugB}/cart`)
        .expect(404);
    } finally {
      await prisma.store.update({
        where: { id: storeB.id },
        data: { isActive: true },
      });
    }
  });
});
