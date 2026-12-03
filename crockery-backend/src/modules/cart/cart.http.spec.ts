import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { StorefrontCartController } from './cart.controller';
import { CartService } from './cart.service';

const RAW_TOKEN = 'phase9-token-phase9-token-phase9-token';

async function buildApp() {
  const cookieHelper = Object.create(CartService.prototype) as CartService;
  const empty = (slug: string) => ({
    message: 'Cart retrieved successfully',
    data: {
      store: { id: `${slug}-id`, slug, currency: 'PKR' },
      items: [],
      itemCount: 0,
      subtotal: '0',
    },
  });
  const cookieName = (slug: string) =>
    cookieHelper.cookieNameForStore(`${slug}-id`);

  const cartService = {
    getPublicCart: jest.fn(async (slug: string, _cookies: object) => ({
      response: empty(slug),
    })),
    addPublicItem: jest.fn(async (slug: string, _cookies: object) => ({
      response: {
        message: 'Item added to cart successfully',
        data: empty(slug).data,
      },
      setCookie: {
        name: cookieName(slug),
        value: RAW_TOKEN,
        options: cookieHelper.cookieOptions(slug),
      },
    })),
    updatePublicItem: jest.fn(async (slug: string, _cookies: object) => ({
      response: {
        message: 'Cart item updated successfully',
        data: empty(slug).data,
      },
    })),
    removePublicItem: jest.fn(async (slug: string, _cookies: object) => ({
      response: {
        message: 'Cart item removed successfully',
        data: empty(slug).data,
      },
    })),
    clearPublicCart: jest.fn(async (slug: string, _cookies: object) => ({
      response: {
        message: 'Cart cleared successfully',
        data: empty(slug).data,
      },
      clearCookie: {
        name: cookieName(slug),
        options: cookieHelper.cookieOptions(slug),
      },
    })),
  };

  const moduleRef = await Test.createTestingModule({
    controllers: [StorefrontCartController],
    providers: [{ provide: CartService, useValue: cartService }],
  }).compile();
  const app = moduleRef.createNestApplication();
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.use(cookieParser());
  await app.init();
  return { app, cartService };
}

describe('Storefront Cart HTTP boundary', () => {
  let app: INestApplication;
  let cartService: Awaited<ReturnType<typeof buildApp>>['cartService'];

  beforeEach(async () => {
    ({ app, cartService } = await buildApp());
  });

  afterEach(async () => {
    await app.close();
  });

  it('sets the real slug path and secure cookie attributes without a Domain', async () => {
    const originalNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const response = await request(app.getHttpServer())
        .post('/storefront/legacy-store/cart/items')
        .send({ productVariantId: 'variant-a', quantity: 1 })
        .expect(201);

      const setCookie = response.headers['set-cookie'][0] as string;
      expect(setCookie).toContain(
        'guest_cart_legacystoreid=phase9-token-phase9-token-phase9-token',
      );
      expect(setCookie).toContain('Path=/storefront/legacy-store');
      expect(setCookie).toContain('HttpOnly');
      expect(setCookie).toContain('SameSite=Lax');
      expect(setCookie).toContain('Secure');
      expect(setCookie).not.toContain('Domain=');
    } finally {
      process.env.NODE_ENV = originalNodeEnv;
    }
  });

  it('sends the scoped cookie on every cart route under its path', async () => {
    const agent = request.agent(app.getHttpServer());
    await agent
      .post('/storefront/legacy-store/cart/items')
      .send({ productVariantId: 'variant-a', quantity: 1 })
      .expect(201);

    await agent.get('/storefront/legacy-store/cart').expect(200);
    await agent
      .post('/storefront/legacy-store/cart/items')
      .send({ productVariantId: 'variant-a', quantity: 1 })
      .expect(201);
    await agent
      .patch('/storefront/legacy-store/cart/items/item-a')
      .send({ quantity: 2 })
      .expect(200);
    await agent
      .delete('/storefront/legacy-store/cart/items/item-a')
      .expect(200);
    await agent.delete('/storefront/legacy-store/cart').expect(200);

    const calls = [
      cartService.getPublicCart.mock.calls.at(-1),
      cartService.addPublicItem.mock.calls.at(-1),
      cartService.updatePublicItem.mock.calls.at(-1),
      cartService.removePublicItem.mock.calls.at(-1),
      cartService.clearPublicCart.mock.calls.at(-1),
    ];
    for (const call of calls) {
      expect(call?.[1]).toMatchObject({
        guest_cart_legacystoreid: RAW_TOKEN,
      });
    }
  });

  it('uses separate cookie names for two stores', async () => {
    const first = await request(app.getHttpServer())
      .post('/storefront/store-a/cart/items')
      .send({ productVariantId: 'variant-a', quantity: 1 })
      .expect(201);
    const second = await request(app.getHttpServer())
      .post('/storefront/store-b/cart/items')
      .send({ productVariantId: 'variant-b', quantity: 1 })
      .expect(201);

    expect(first.headers['set-cookie'][0]).toMatch(/^guest_cart_storeaid=/);
    expect(second.headers['set-cookie'][0]).toMatch(/^guest_cart_storebid=/);
  });

  it('all public cart routes work without JWT authentication', async () => {
    await request(app.getHttpServer())
      .get('/storefront/legacy-store/cart')
      .expect(200);
    await request(app.getHttpServer())
      .post('/storefront/legacy-store/cart/items')
      .send({ productVariantId: 'variant-a', quantity: 1 })
      .expect(201);
    await request(app.getHttpServer())
      .patch('/storefront/legacy-store/cart/items/item-a')
      .send({ quantity: 1 })
      .expect(200);
    await request(app.getHttpServer())
      .delete('/storefront/legacy-store/cart/items/item-a')
      .expect(200);
    await request(app.getHttpServer())
      .delete('/storefront/legacy-store/cart')
      .expect(200);
  });

  it.each([
    'storeId',
    'cartId',
    'userId',
    'customerId',
    'price',
    'unitPrice',
    'discount',
    'subtotal',
    'total',
    'guestToken',
    'guestTokenHash',
  ])('rejects client-controlled %s', async (field) => {
    await request(app.getHttpServer())
      .post('/storefront/legacy-store/cart/items')
      .send({ productVariantId: 'variant-a', quantity: 1, [field]: 'forged' })
      .expect(400);
    expect(cartService.addPublicItem).not.toHaveBeenCalled();
  });

  it.each([0, -1, 1.5, 1000, 'garbage'])(
    'rejects invalid quantity %p',
    async (quantity) => {
      await request(app.getHttpServer())
        .post('/storefront/legacy-store/cart/items')
        .send({ productVariantId: 'variant-a', quantity })
        .expect(400);
      expect(cartService.addPublicItem).not.toHaveBeenCalled();
    },
  );

  it('PATCH accepts only an absolute quantity field', async () => {
    await request(app.getHttpServer())
      .patch('/storefront/legacy-store/cart/items/item-a')
      .send({ quantity: 2, price: '0.01' })
      .expect(400);
    expect(cartService.updatePublicItem).not.toHaveBeenCalled();
  });
});
