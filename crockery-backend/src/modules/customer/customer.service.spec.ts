import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { CreateCustomerDto, UpdateCustomerDto } from './dto';
import { CustomerService } from './customer.service';
import { makeFakeCustomerDb } from './testing/fake-customer-db';

const STORE_A = 'store-a';
const STORE_B = 'store-b';

function setup() {
  const fake = makeFakeCustomerDb();
  return { ...fake, service: new CustomerService(fake.db) };
}

// Mirrors what the global ValidationPipe (transform: true) hands to the service.
const dto = (body: object) => plainToInstance(CreateCustomerDto, body);

describe('CustomerService - creation & identity', () => {
  it('A. a customer belongs to exactly one store, taken from the route (never the body)', async () => {
    const { service, customers } = setup();
    await service.create(STORE_A, { firstName: 'Ayesha', storeId: STORE_B } as any);

    expect(customers).toHaveLength(1);
    expect(customers[0].storeId).toBe(STORE_A);
  });

  it('does not expose storeId in responses', async () => {
    const { service } = setup();
    const res = await service.create(STORE_A, { firstName: 'Ayesha' });
    expect(Object.keys(res.data).sort()).toEqual(
      ['createdAt', 'email', 'firstName', 'id', 'isActive', 'lastName', 'phone', 'updatedAt'],
    );
  });

  it('creates active customers by default and does not invent contact data', async () => {
    const { service } = setup();
    const res = await service.create(STORE_A, { firstName: 'Walk-in' });
    expect(res.data).toMatchObject({ isActive: true, email: null, phone: null, lastName: null });
  });

  it('rejects a completely empty customer', async () => {
    const { service } = setup();
    await expect(service.create(STORE_A, {})).rejects.toThrow(BadRequestException);
    await expect(service.create(STORE_A, { firstName: '   ' })).rejects.toThrow(BadRequestException);
  });

  it('B. the same email can exist in different stores', async () => {
    const { service } = setup();
    await service.create(STORE_A, { email: 'sara@example.com' });
    await expect(service.create(STORE_B, { email: 'sara@example.com' })).resolves.toBeDefined();
  });

  it('B. the same phone can exist in different stores', async () => {
    const { service } = setup();
    await service.create(STORE_A, { phone: '03001234567' });
    await expect(service.create(STORE_B, { phone: '03001234567' })).resolves.toBeDefined();
  });

  it('C. a duplicate email within the same store is rejected with 409', async () => {
    const { service } = setup();
    await service.create(STORE_A, { email: 'sara@example.com' });
    await expect(service.create(STORE_A, { email: 'sara@example.com' })).rejects.toThrow(
      new ConflictException('A customer with this email already exists in this store'),
    );
  });

  it('C. emails are compared normalized (case + whitespace)', async () => {
    const { service, customers } = setup();
    await service.create(STORE_A, dto({ email: '  Sara@Example.COM ' }));

    expect(customers[0].email).toBe('sara@example.com');
    await expect(service.create(STORE_A, dto({ email: 'SARA@example.com' }))).rejects.toThrow(ConflictException);
  });

  it('C. the service itself normalizes email even if a caller bypasses the DTO', async () => {
    const { service, customers } = setup();
    await service.create(STORE_A, { email: '  MiXeD@Example.com ' });
    expect(customers[0].email).toBe('mixed@example.com');
  });

  it('C. a duplicate phone within the same store is rejected with 409', async () => {
    const { service } = setup();
    await service.create(STORE_A, { phone: '03001234567' });
    await expect(service.create(STORE_A, { phone: '03001234567' })).rejects.toThrow(
      new ConflictException('A customer with this phone already exists in this store'),
    );
  });

  it('many contact-less customers may coexist in one store (NULLs never collide)', async () => {
    const { service } = setup();
    await service.create(STORE_A, { firstName: 'One' });
    await service.create(STORE_A, { firstName: 'Two' });
    await service.create(STORE_A, { firstName: 'Three', email: 'x@example.com' });
    await expect(service.create(STORE_A, { firstName: 'Four', phone: '03111111111' })).resolves.toBeDefined();
  });

  it('customers may have an email without a phone and a phone without an email', async () => {
    const { service } = setup();
    const a = await service.create(STORE_A, { email: 'only-email@example.com' });
    const b = await service.create(STORE_A, { phone: '03001112222' });
    expect(a.data.phone).toBeNull();
    expect(b.data.email).toBeNull();
  });
});

describe('CustomerService - update & isolation', () => {
  it('updates fields, normalizes email, and can deactivate/reactivate', async () => {
    const { service } = setup();
    const { data } = await service.create(STORE_A, { firstName: 'Ayesha', email: 'a@example.com' });

    const res = await service.update(STORE_A, data.id, dto({ email: ' NEW@Example.com ', isActive: false }) as UpdateCustomerDto);
    expect(res.data).toMatchObject({ email: 'new@example.com', isActive: false, firstName: 'Ayesha' });

    const back = await service.update(STORE_A, data.id, { isActive: true });
    expect(back.data.isActive).toBe(true);
  });

  it('can clear email and phone with null', async () => {
    const { service } = setup();
    const { data } = await service.create(STORE_A, { firstName: 'A', email: 'a@example.com', phone: '03001234567' });

    const res = await service.update(STORE_A, data.id, { email: null, phone: null });
    expect(res.data).toMatchObject({ email: null, phone: null });
  });

  it('C. updating to an email another customer in the same store already has -> 409', async () => {
    const { service } = setup();
    await service.create(STORE_A, { email: 'taken@example.com' });
    const other = await service.create(STORE_A, { email: 'other@example.com' });

    await expect(service.update(STORE_A, other.data.id, { email: 'Taken@example.com' })).rejects.toThrow(ConflictException);
  });

  it('keeping your own email on update is not a conflict', async () => {
    const { service } = setup();
    const { data } = await service.create(STORE_A, { email: 'me@example.com' });
    await expect(service.update(STORE_A, data.id, { email: 'me@example.com', firstName: 'Me' })).resolves.toBeDefined();
  });

  it('D. Store A cannot read a Store B customer (404)', async () => {
    const { service } = setup();
    const { data } = await service.create(STORE_B, { firstName: 'Secret' });
    await expect(service.findOne(STORE_A, data.id)).rejects.toThrow(NotFoundException);
  });

  it('E. Store A cannot update or deactivate a Store B customer (404) and nothing changes', async () => {
    const { service, customers } = setup();
    const { data } = await service.create(STORE_B, { firstName: 'Secret' });

    await expect(service.update(STORE_A, data.id, { firstName: 'Hacked' })).rejects.toThrow(NotFoundException);
    await expect(service.update(STORE_A, data.id, { isActive: false })).rejects.toThrow(NotFoundException);
    expect(customers[0]).toMatchObject({ firstName: 'Secret', isActive: true });
  });

  it('uses the same NotFound for a foreign-store id and a missing id (no ownership leak)', async () => {
    const { service } = setup();
    const { data } = await service.create(STORE_B, { firstName: 'Secret' });
    const foreign = await service.findOne(STORE_A, data.id).catch((e) => e);
    const missing = await service.findOne(STORE_A, 'nope').catch((e) => e);
    expect(foreign.message).toBe(missing.message);
  });

  it('never writes storeId on update, even if a caller bypasses the DTO', async () => {
    const { service, db } = setup();
    const { data } = await service.create(STORE_A, { firstName: 'A' });
    await service.update(STORE_A, data.id, { firstName: 'B', storeId: STORE_B } as any);

    expect(db.customer.update.mock.calls[0][0].data).not.toHaveProperty('storeId');
  });
});

describe('CustomerService - list, search & detail', () => {
  async function seed() {
    const ctx = setup();
    const { service } = ctx;
    await service.create(STORE_A, { firstName: 'Ayesha', lastName: 'Khan', email: 'ayesha@example.com', phone: '03001111111' });
    await service.create(STORE_A, { firstName: 'Bilal', lastName: 'Ahmed', email: 'bilal@example.com', phone: '03002222222' });
    const inactive = await service.create(STORE_A, { firstName: 'Dormant', lastName: 'Khan' });
    await service.update(STORE_A, inactive.data.id, { isActive: false });
    await service.create(STORE_B, { firstName: 'Ayesha', lastName: 'Rival', email: 'ayesha@rival.com', phone: '03009999999' });
    return ctx;
  }

  it('F. lists only the selected store\'s customers', async () => {
    const { service } = await seed();
    const res = await service.findAll(STORE_A, {});

    expect(res.meta.total).toBe(3);
    expect(res.data.map((c) => c.firstName).sort()).toEqual(['Ayesha', 'Bilal', 'Dormant']);
    expect(res.data.some((c) => c.email === 'ayesha@rival.com')).toBe(false);
  });

  it('F. always puts storeId in the query, ahead of any filter', async () => {
    const { service, db } = await seed();
    await service.findAll(STORE_A, { search: 'x', isActive: true });

    const where = db.customer.findMany.mock.calls.at(-1)[0].where;
    expect(Object.keys(where)[0]).toBe('storeId');
    expect(where.storeId).toBe(STORE_A);
    expect(db.customer.count.mock.calls.at(-1)[0].where.storeId).toBe(STORE_A);
  });

  it('G. search matches name, email and phone but never crosses stores', async () => {
    const { service } = await seed();

    const byName = await service.findAll(STORE_A, { search: 'ayesha' });
    expect(byName.data.map((c) => c.email)).toEqual(['ayesha@example.com']);

    const byEmail = await service.findAll(STORE_A, { search: 'BILAL@' });
    expect(byEmail.data).toHaveLength(1);

    const byPhone = await service.findAll(STORE_A, { search: '0300222' });
    expect(byPhone.data).toHaveLength(1);

    const rival = await service.findAll(STORE_A, { search: 'rival' });
    expect(rival.data).toHaveLength(0);
    const rivalPhone = await service.findAll(STORE_A, { search: '03009999999' });
    expect(rivalPhone.data).toHaveLength(0);
  });

  it('search matches a full name across first + last name', async () => {
    const { service } = await seed();
    const res = await service.findAll(STORE_A, { search: 'ayesha khan' });
    expect(res.data.map((c) => c.email)).toEqual(['ayesha@example.com']);
  });

  it('filters by active status', async () => {
    const { service } = await seed();
    expect((await service.findAll(STORE_A, { isActive: false })).data.map((c) => c.firstName)).toEqual(['Dormant']);
    expect((await service.findAll(STORE_A, { isActive: true })).meta.total).toBe(2);
  });

  it('paginates and returns the standard meta envelope', async () => {
    const { service } = await seed();
    const page1 = await service.findAll(STORE_A, { page: 1, limit: 2 });
    const page2 = await service.findAll(STORE_A, { page: 2, limit: 2 });

    expect(page1.data).toHaveLength(2);
    expect(page2.data).toHaveLength(1);
    expect(page1.meta).toEqual({ total: 3, page: 1, limit: 2, totalPages: 2 });
  });

  it('list rows carry an addressCount but no addresses or storeId', async () => {
    const { service } = await seed();
    const row = (await service.findAll(STORE_A, { limit: 1 })).data[0] as any;
    expect(row.addressCount).toBe(0);
    expect(row).not.toHaveProperty('addresses');
    expect(row).not.toHaveProperty('storeId');
    expect(row).not.toHaveProperty('_count');
  });

  it('detail includes the customer\'s addresses (default first) and nothing order-related', async () => {
    const { service, addresses } = await seed();
    const customer = (await service.findAll(STORE_A, { search: 'bilal' })).data[0];
    const now = new Date();
    addresses.push(
      { id: 'a-old', customerId: customer.id, isDefault: false, fullName: 'B', phone: '1', addressLine1: 'x', city: 'K', country: 'PK', label: null, addressLine2: null, stateProvince: null, postalCode: null, createdAt: now, updatedAt: now },
      { id: 'a-def', customerId: customer.id, isDefault: true, fullName: 'B', phone: '1', addressLine1: 'y', city: 'L', country: 'PK', label: null, addressLine2: null, stateProvince: null, postalCode: null, createdAt: new Date(now.getTime() + 1000), updatedAt: now },
    );

    const res = await service.findOne(STORE_A, customer.id);
    expect(res.data.addresses.map((a) => a.id)).toEqual(['a-def', 'a-old']);
    expect(res.data).not.toHaveProperty('orders');
    expect(res.data).not.toHaveProperty('storeId');
  });
});
