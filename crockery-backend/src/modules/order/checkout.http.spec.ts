import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { CheckoutController } from './checkout.controller';
import { CheckoutService } from './checkout.service';

const validBody = () => ({
  firstName: ' Adnan ',
  lastName: ' Moeen ',
  phone: '03001234567',
  email: ' USER@Example.COM ',
  shippingAddress: {
    addressLine1: ' Street 1 ',
    city: ' Lahore ',
    country: 'pk',
  },
  paymentMethod: 'COD',
  checkoutKey: '550e8400-e29b-41d4-a716-446655440000',
});

async function buildApp() {
  const checkoutService = {
    checkout: jest.fn(async (_slug: string, _cookies: object, dto: any) => ({
      response: { message: 'Order placed successfully', data: dto },
      clearCookies: [
        {
          name: 'guest_cart_storeid',
          options: {
            httpOnly: true,
            sameSite: 'lax',
            secure: false,
            path: '/storefront/store-a',
          },
        },
      ],
    })),
  };
  const moduleRef = await Test.createTestingModule({
    controllers: [CheckoutController],
    providers: [{ provide: CheckoutService, useValue: checkoutService }],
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
  return { app, checkoutService };
}

describe('Guest checkout HTTP boundary', () => {
  let app: INestApplication;
  let checkoutService: Awaited<ReturnType<typeof buildApp>>['checkoutService'];

  beforeEach(async () => {
    ({ app, checkoutService } = await buildApp());
  });
  afterEach(async () => app.close());

  it('is public, transforms normalized DTO values, and clears the cart cookie', async () => {
    const response = await request(app.getHttpServer())
      .post('/storefront/store-a/checkout')
      .set('Cookie', 'guest_cart_storeid=raw-token')
      .send(validBody())
      .expect(201);

    expect(checkoutService.checkout).toHaveBeenCalledWith(
      'store-a',
      { guest_cart_storeid: 'raw-token' },
      expect.objectContaining({
        firstName: 'Adnan',
        lastName: 'Moeen',
        email: 'user@example.com',
        shippingAddress: expect.objectContaining({
          addressLine1: 'Street 1',
          city: 'Lahore',
          country: 'PK',
        }),
      }),
    );
    expect(response.headers['set-cookie'][0]).toContain(
      'Path=/storefront/store-a',
    );
  });

  it.each([
    'storeId',
    'cartId',
    'customerId',
    'userId',
    'subtotal',
    'shippingAmount',
    'discountAmount',
    'total',
    'unitPrice',
    'price',
    'lineTotal',
    'currency',
    'orderStatus',
    'paymentStatus',
  ])('rejects forged field %s', async (field) => {
    await request(app.getHttpServer())
      .post('/storefront/store-a/checkout')
      .send({ ...validBody(), [field]: 'forged' })
      .expect(400);
    expect(checkoutService.checkout).not.toHaveBeenCalled();
  });

  it('accepts only COD', async () => {
    await request(app.getHttpServer())
      .post('/storefront/store-a/checkout')
      .send({ ...validBody(), paymentMethod: 'CARD' })
      .expect(400);
  });

  it.each([
    ['firstName', { firstName: '' }],
    ['phone', { phone: '' }],
    ['shippingAddress', { shippingAddress: undefined }],
    [
      'addressLine1',
      { shippingAddress: { ...validBody().shippingAddress, addressLine1: '' } },
    ],
    ['city', { shippingAddress: { ...validBody().shippingAddress, city: '' } }],
    [
      'country',
      { shippingAddress: { ...validBody().shippingAddress, country: '' } },
    ],
    ['checkoutKey', { checkoutKey: 'short' }],
  ])('validates required %s', async (_field, override) => {
    await request(app.getHttpServer())
      .post('/storefront/store-a/checkout')
      .send({ ...validBody(), ...override })
      .expect(400);
  });

  it('does not expose a public Order GET route', async () => {
    await request(app.getHttpServer())
      .get('/storefront/store-a/checkout/order-id')
      .expect(404);
  });
});
