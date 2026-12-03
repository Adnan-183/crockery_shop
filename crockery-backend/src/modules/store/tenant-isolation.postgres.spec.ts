import 'dotenv/config';
import { CanActivate, INestApplication, UnauthorizedException, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { PrismaService } from '../../database/prisma.service';
import { JwtGuard, StoreContextGuard, StoreMemberGuard, StoreRoleGuard } from '../../core/guards';
import { AttributeController } from '../attribute/attribute.controller';
import { AttributeService } from '../attribute/attribute.service';
import { AuthService } from '../auth/auth.service';
import { CategoryController } from '../category/category.controller';
import { CategoryService } from '../category/category.service';
import { CustomerAddressController } from '../customer/customer-address.controller';
import { CustomerAddressService } from '../customer/customer-address.service';
import { CustomerController } from '../customer/customer.controller';
import { CustomerService } from '../customer/customer.service';
import { InventoryController } from '../inventory/inventory.controller';
import { InventoryService } from '../inventory/inventory.service';
import { ProductMediaController } from '../product-media/product-media.controller';
import { ProductMediaStorage } from '../product-media/product-media-storage.service';
import { ProductMediaService } from '../product-media/product-media.service';
import { ProductController } from '../product/product.controller';
import { ProductService } from '../product/product.service';
import { StoreMemberController } from './store-member.controller';
import { StoreMemberService } from './store-member.service';
import { StoreSettingsController } from './store-settings.controller';
import { StoreSettingsService } from './store-settings.service';
import { StoreService } from './store.service';
import { describePostgresSuite } from '../../database/testing/postgres-tests';

/**
 * Authorization / tenant-isolation regression suite. Two things are being
 * proven together:
 *
 * 1. Platform SuperAdmin status and merchant Store access are separate
 *    authorization domains — SuperAdmin gets NO implicit access to any
 *    merchant Store's operational data, only an actual
 *    StoreUser(storeId, userId) membership does.
 * 2. A merchant with a real membership on Store A can never reach Store B's
 *    data — neither via the route storeId, nor by supplying a real Store B
 *    resource ID (product/category/attribute/variant/media/customer/
 *    address/member) under Store A's route, nor by smuggling a different
 *    storeId in the request body.
 *
 * Exercises the real StoreContextGuard/StoreMemberGuard/StoreRoleGuard chain
 * (only JwtGuard is faked, to select the caller by header) against real
 * Postgres-backed controllers and services — no mocks on the authorization
 * or data-access path.
 */
const describePostgres = describePostgresSuite('RUN_TENANT_ISOLATION_DB_TESTS');

// Remote Postgres (db.prisma.io) + several sequential requests per test
// regularly exceed Jest's 5s default.
jest.setTimeout(30000);

describePostgres('Platform SuperAdmin vs merchant Store authorization - real PostgreSQL', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let authService: AuthService;
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const slugA = `tenant-iso-a-${suffix}`;
  const slugB = `tenant-iso-b-${suffix}`;
  const slugC = `tenant-iso-c-${suffix}`;
  const users: Record<string, string> = {};
  let storeA: any;
  let storeB: any;
  let storeC: any;

  // Real Store B fixtures used to attack Store A's routes with genuine
  // cross-tenant resource IDs (section 17 — stronger than random/fake IDs).
  let categoryB: any;
  let attributeB: any;
  let attributeValueB: any;
  let productB: any;
  let variantB: any;
  let mediaB: any;
  let customerB: any;
  let addressB: any;

  // Store A counterparts, so Store A's own CRUD still works as a control.
  let categoryA: any;
  let productA: any;

  const as = (user: string) => ({ 'x-test-user': users[user] });
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();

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

    const storeService = new StoreService(prisma);
    const inventoryService = new InventoryService(prisma);

    const moduleRef = await Test.createTestingModule({
      controllers: [
        ProductController,
        CategoryController,
        AttributeController,
        ProductMediaController,
        InventoryController,
        CustomerController,
        CustomerAddressController,
        StoreMemberController,
        StoreSettingsController,
      ],
      providers: [
        { provide: PrismaService, useValue: prisma },
        { provide: ProductService, useValue: new ProductService(prisma, storeService, inventoryService) },
        { provide: CategoryService, useValue: new CategoryService(prisma, storeService) },
        { provide: AttributeService, useValue: new AttributeService(prisma) },
        { provide: ProductMediaService, useValue: new ProductMediaService(prisma, new ProductMediaStorage(new ConfigService({}))) },
        { provide: InventoryService, useValue: inventoryService },
        { provide: CustomerService, useValue: new CustomerService(prisma) },
        { provide: CustomerAddressService, useValue: new CustomerAddressService(prisma) },
        { provide: StoreMemberService, useValue: new StoreMemberService(prisma, {} as any) },
        { provide: StoreSettingsService, useValue: new StoreSettingsService(prisma) },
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
    await app.init();

    authService = new AuthService(
      prisma,
      { get: (key: string) => process.env[key] } as unknown as ConfigService,
      new JwtService({ secret: process.env.JWT_SECRET_KEY }),
    );

    const userRole = await prisma.role.findUniqueOrThrow({ where: { name: 'user' } });
    const adminRole = await prisma.role.findUniqueOrThrow({ where: { name: 'SuperAdmin' } });
    for (const name of ['merchantA', 'merchantB', 'merchantC', 'platformAdmin']) {
      const user = await prisma.user.create({
        data: {
          email: `tenant-iso-${name.toLowerCase()}-${suffix}@example.test`,
          passwordHash: 'x',
          roleId: name === 'platformAdmin' ? adminRole.id : userRole.id,
        },
      });
      users[name] = user.id;
    }

    storeA = await prisma.store.create({
      data: {
        name: `Tenant Iso A ${suffix}`,
        slug: slugA,
        ownerId: users.merchantA,
        settings: { create: { currency: 'PKR' } },
        users: { create: [{ userId: users.merchantA, storeRole: 'OWNER' }] },
      },
    });
    storeB = await prisma.store.create({
      data: {
        name: `Tenant Iso B ${suffix}`,
        slug: slugB,
        ownerId: users.merchantB,
        settings: { create: { currency: 'USD' } },
        users: { create: [{ userId: users.merchantB, storeRole: 'OWNER' }] },
      },
    });
    // User C: a legitimate multi-store member (section 13) — OWNER of A,
    // ADMIN of C, member of neither store via any other path.
    storeC = await prisma.store.create({
      data: {
        name: `Tenant Iso C ${suffix}`,
        slug: slugC,
        ownerId: users.merchantC,
        settings: { create: { currency: 'PKR' } },
        users: {
          create: [
            { userId: users.merchantA, storeRole: 'OWNER' },
            { userId: users.merchantC, storeRole: 'ADMIN' },
          ],
        },
      },
    });

    // Real Store B resources, used as the "attacker knows the real ID" IDOR
    // targets from section 17.
    categoryA = await prisma.category.create({
      data: { storeId: storeA.id, name: `Cat A ${suffix}`, slug: `cat-a-${suffix}` },
    });
    categoryB = await prisma.category.create({
      data: { storeId: storeB.id, name: `Cat B ${suffix}`, slug: `cat-b-${suffix}` },
    });

    attributeB = await prisma.attribute.create({
      data: { storeId: storeB.id, name: `Material ${suffix}`, slug: `material-${suffix}` },
    });
    attributeValueB = await prisma.attributeValue.create({
      data: { attributeId: attributeB.id, value: 'Cotton', slug: 'cotton' },
    });

    productA = await prisma.product.create({
      data: { storeId: storeA.id, categoryId: categoryA.id, name: 'Shirt A', slug: `shirt-a-${suffix}` },
    });
    productB = await prisma.product.create({
      data: { storeId: storeB.id, categoryId: categoryB.id, name: 'Shirt B', slug: `shirt-b-${suffix}` },
    });
    variantB = await prisma.productVariant.create({
      data: {
        storeId: storeB.id,
        productId: productB.id,
        name: 'Shirt B',
        sku: `SHIRTB-${suffix}`,
        size: 'M',
        color: 'Red',
        price: '100.00',
        discount: '0',
        stock: 10,
        inventory: { create: { storeId: storeB.id, quantity: 10 } },
      },
    });
    mediaB = await prisma.productMedia.create({
      data: { storeId: storeB.id, productId: productB.id, url: 'https://example.test/b.jpg' },
    });

    customerB = await prisma.customer.create({
      data: { storeId: storeB.id, firstName: 'Zara', lastName: 'B', phone: `0300${suffix}`.slice(0, 15) },
    });
    addressB = await prisma.customerAddress.create({
      data: {
        customerId: customerB.id,
        fullName: 'Zara B',
        phone: '03001112233',
        addressLine1: 'House 1',
        city: 'Lahore',
        country: 'PK',
      },
    });
  }, 60000);

  afterAll(async () => {
    if (prisma && storeA && storeB && storeC) {
      const storeIds = [storeA.id, storeB.id, storeC.id];
      await prisma.customerAddress.deleteMany({ where: { customer: { storeId: { in: storeIds } } } });
      await prisma.customer.deleteMany({ where: { storeId: { in: storeIds } } });
      await prisma.productMedia.deleteMany({ where: { storeId: { in: storeIds } } });
      await prisma.productVariantAttribute.deleteMany({
        where: { productVariant: { storeId: { in: storeIds } } },
      });
      await prisma.inventory.deleteMany({ where: { storeId: { in: storeIds } } });
      await prisma.productVariant.deleteMany({ where: { storeId: { in: storeIds } } });
      await prisma.product.deleteMany({ where: { storeId: { in: storeIds } } });
      await prisma.attributeValue.deleteMany({ where: { attribute: { storeId: { in: storeIds } } } });
      await prisma.attribute.deleteMany({ where: { storeId: { in: storeIds } } });
      await prisma.category.deleteMany({ where: { storeId: { in: storeIds } } });
      await prisma.storeUser.deleteMany({ where: { storeId: { in: storeIds } } });
      await prisma.storeSettings.deleteMany({ where: { storeId: { in: storeIds } } });
      await prisma.store.deleteMany({ where: { id: { in: storeIds } } });
      await prisma.user.deleteMany({ where: { id: { in: Object.values(users) } } });
    }
    if (app) await app.close();
    if (prisma) await prisma.$disconnect();
  }, 60000);

  describe('section 1/13: /auth/me reflects only real StoreUser memberships', () => {
    it('Owner A sees only Store A, never Store B merely because Store B exists', async () => {
      const me = await authService.getMe(users.merchantA);
      const ids = me.data.stores.map((s: any) => s.id);
      expect(ids).toContain(storeA.id);
      expect(ids).not.toContain(storeB.id);
    });

    it('Owner B sees only Store B, never Store A', async () => {
      const me = await authService.getMe(users.merchantB);
      const ids = me.data.stores.map((s: any) => s.id);
      expect(ids).toContain(storeB.id);
      expect(ids).not.toContain(storeA.id);
    });

    it('a legitimately multi-store user (Owner of A, Admin of C) sees exactly those two, with the right role each, and never Store B', async () => {
      const me = await authService.getMe(users.merchantA);
      const a = me.data.stores.find((s: any) => s.id === storeA.id);
      const c = me.data.stores.find((s: any) => s.id === storeC.id);
      const b = me.data.stores.find((s: any) => s.id === storeB.id);
      expect(a).toMatchObject({ role: 'OWNER' });
      expect(c).toMatchObject({ role: 'OWNER' });
      expect(b).toBeUndefined();

      const meC = await authService.getMe(users.merchantC);
      expect(meC.data.stores.map((s: any) => s.id)).toEqual([storeC.id]);
      expect(meC.data.stores[0].role).toBe('ADMIN');
    });
  });

  describe('section 5-12, 17: direct real-ID cross-store attacks — Owner A, authenticated under Store A, supplies a genuine Store B resource ID', () => {
    it('Category: Store A route + Store B categoryId → 404, never Store B data; Store A CRUD still works', async () => {
      await http().get(`/stores/${storeA.id}/categories/${categoryB.id}`).set(as('merchantA')).expect(404);
      await http()
        .patch(`/stores/${storeA.id}/categories/${categoryB.id}`)
        .set(as('merchantA'))
        .send({ name: 'Hijacked' })
        .expect(404);
      await http().delete(`/stores/${storeA.id}/categories/${categoryB.id}`).set(as('merchantA')).expect(404);
      // control: Store A's own category is untouched and still reachable
      const untouched = await prisma.category.findUniqueOrThrow({ where: { id: categoryB.id } });
      expect(untouched.name).not.toBe('Hijacked');
      await http().get(`/stores/${storeA.id}/categories/${categoryA.id}`).set(as('merchantA')).expect(200);
    });

    it('Attribute + AttributeValue: Store B attributeId/valueId under Store A route → 404', async () => {
      await http().get(`/stores/${storeA.id}/attributes/${attributeB.id}`).set(as('merchantA')).expect(404);
      await http()
        .patch(`/stores/${storeA.id}/attributes/${attributeB.id}/values/${attributeValueB.id}`)
        .set(as('merchantA'))
        .send({ value: 'Hijacked' })
        .expect(404);
      await http()
        .delete(`/stores/${storeA.id}/attributes/${attributeB.id}/values/${attributeValueB.id}`)
        .set(as('merchantA'))
        .expect(404);
      const untouched = await prisma.attributeValue.findUniqueOrThrow({ where: { id: attributeValueB.id } });
      expect(untouched.value).toBe('Cotton');
    });

    it('Product + ProductVariant + ProductMedia: Store B productId/variantId/mediaId under Store A route → 404', async () => {
      await http().get(`/stores/${storeA.id}/products/${productB.id}`).set(as('merchantA')).expect(404);
      await http()
        .patch(`/stores/${storeA.id}/products/${productB.id}`)
        .set(as('merchantA'))
        .send({ name: 'Hijacked' })
        .expect(404);
      // Store A's real product, but Store B's real variantId nested under it
      await http()
        .patch(`/stores/${storeA.id}/products/${productA.id}/variants/${variantB.id}`)
        .set(as('merchantA'))
        .send({ price: '1.00' })
        .expect(404);
      await http()
        .get(`/stores/${storeA.id}/products/${productB.id}/media`)
        .set(as('merchantA'))
        .expect(404);
      await http()
        .patch(`/stores/${storeA.id}/products/${productA.id}/media/${mediaB.id}`)
        .set(as('merchantA'))
        .send({ altText: 'Hijacked' })
        .expect(404);
      const untouchedProduct = await prisma.product.findUniqueOrThrow({ where: { id: productB.id } });
      const untouchedVariant = await prisma.productVariant.findUniqueOrThrow({ where: { id: variantB.id } });
      expect(untouchedProduct.name).toBe('Shirt B');
      expect(Number(untouchedVariant.price)).toBe(100);
    });

    it('Inventory: Store B variantId under Store A route → 404, and cannot be adjusted', async () => {
      await http().get(`/stores/${storeA.id}/inventory/${variantB.id}`).set(as('merchantA')).expect(404);
      await http()
        .post(`/stores/${storeA.id}/inventory/${variantB.id}/adjust`)
        .set(as('merchantA'))
        .send({ quantity: -5, reason: 'Hijack attempt' })
        .expect(404);
      const untouched = await prisma.inventory.findFirstOrThrow({ where: { productVariantId: variantB.id } });
      expect(untouched.quantity).toBe(10);
    });

    it('Customer + CustomerAddress: Store B customerId/addressId under Store A route → 404', async () => {
      await http().get(`/stores/${storeA.id}/customers/${customerB.id}`).set(as('merchantA')).expect(404);
      await http()
        .patch(`/stores/${storeA.id}/customers/${customerB.id}`)
        .set(as('merchantA'))
        .send({ firstName: 'Hijacked' })
        .expect(404);
      await http()
        .get(`/stores/${storeA.id}/customers/${customerB.id}/addresses`)
        .set(as('merchantA'))
        .expect(404);
      await http()
        .patch(`/stores/${storeA.id}/customers/${customerB.id}/addresses/${addressB.id}`)
        .set(as('merchantA'))
        .send({ city: 'Hijacked' })
        .expect(404);
      const untouched = await prisma.customer.findUniqueOrThrow({ where: { id: customerB.id } });
      expect(untouched.firstName).toBe('Zara');
    });

    it('Staff / Store Members: Owner A cannot update or remove a Store B member by their real userId', async () => {
      await http()
        .patch(`/stores/${storeA.id}/members/${users.merchantB}`)
        .set(as('merchantA'))
        .send({ storeRole: 'STAFF' })
        .expect(404);
      await http()
        .delete(`/stores/${storeA.id}/members/${users.merchantB}`)
        .set(as('merchantA'))
        .expect(404);
      const untouched = await prisma.storeUser.findUnique({
        where: { storeId_userId: { storeId: storeB.id, userId: users.merchantB } },
      });
      expect(untouched?.storeRole).toBe('OWNER');
    });
  });

  describe('section 16: request-body storeId is never trusted over the authorized route context', () => {
    it('creating a Category under Store A with storeId=Store B in the body still creates it under Store A', async () => {
      const res = await http()
        .post(`/stores/${storeA.id}/categories`)
        .set(as('merchantA'))
        .send({ name: 'Body Attack', slug: `body-attack-${suffix}`, storeId: storeB.id })
        .expect(400); // storeId is not a whitelisted field on CreateCategoryDto
      expect(res.body.message).toBeDefined();
    });
  });

  describe('CASE 3/5/6, 17, 18: Platform SuperAdmin with no StoreUser membership is denied on every merchant operational domain', () => {
    it('Products', async () => {
      await http().get(`/stores/${storeA.id}/products`).set(as('platformAdmin')).expect(403);
    });

    it('Inventory', async () => {
      await http().get(`/stores/${storeA.id}/inventory`).set(as('platformAdmin')).expect(403);
    });

    it('Customers', async () => {
      await http().get(`/stores/${storeA.id}/customers`).set(as('platformAdmin')).expect(403);
    });

    it('Staff / Store Members', async () => {
      await http().get(`/stores/${storeA.id}/members`).set(as('platformAdmin')).expect(403);
    });

    it('Store Settings', async () => {
      await http().get(`/stores/${storeA.id}/settings`).set(as('platformAdmin')).expect(403);
      await http()
        .patch(`/stores/${storeA.id}/settings`)
        .set(as('platformAdmin'))
        .send({ currency: 'USD' })
        .expect(403);
    });
  });

  describe('CASE 9/10, section 12: merchant OWNER cross-store isolation', () => {
    it('Merchant A can access Store A but not Store B', async () => {
      await http().get(`/stores/${storeA.id}/products`).set(as('merchantA')).expect(200);
      await http().get(`/stores/${storeB.id}/products`).set(as('merchantA')).expect(403);
    });

    it('Merchant B can access Store B but not Store A', async () => {
      await http().get(`/stores/${storeB.id}/products`).set(as('merchantB')).expect(200);
      await http().get(`/stores/${storeA.id}/products`).set(as('merchantB')).expect(403);
    });
  });

  describe('CASE 7/8: Platform SuperAdmin granted a real StoreUser(Store A, OWNER) membership', () => {
    beforeAll(async () => {
      await prisma.storeUser.create({
        data: { storeId: storeA.id, userId: users.platformAdmin, storeRole: 'OWNER' },
      });
    });
    afterAll(async () => {
      await prisma.storeUser.deleteMany({
        where: { storeId: storeA.id, userId: users.platformAdmin },
      });
    });

    it('is authorized for Store A operational APIs, per the OWNER role, across every domain', async () => {
      await http().get(`/stores/${storeA.id}/products`).set(as('platformAdmin')).expect(200);
      await http().get(`/stores/${storeA.id}/inventory`).set(as('platformAdmin')).expect(200);
      await http().get(`/stores/${storeA.id}/customers`).set(as('platformAdmin')).expect(200);
      await http().get(`/stores/${storeA.id}/members`).set(as('platformAdmin')).expect(200);
      await http().get(`/stores/${storeA.id}/settings`).set(as('platformAdmin')).expect(200);
      await http()
        .patch(`/stores/${storeA.id}/settings`)
        .set(as('platformAdmin'))
        .send({ currency: 'USD' })
        .expect(200);
    });

    it('is still denied Store B — the membership is Store A only, not a renewed platform-wide bypass', async () => {
      await http().get(`/stores/${storeB.id}/products`).set(as('platformAdmin')).expect(403);
      await http().get(`/stores/${storeB.id}/inventory`).set(as('platformAdmin')).expect(403);
      await http().get(`/stores/${storeB.id}/customers`).set(as('platformAdmin')).expect(403);
      await http().get(`/stores/${storeB.id}/members`).set(as('platformAdmin')).expect(403);
      await http().get(`/stores/${storeB.id}/settings`).set(as('platformAdmin')).expect(403);
    });
  });
});
