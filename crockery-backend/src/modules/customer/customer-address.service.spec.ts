import { BadRequestException, NotFoundException } from '@nestjs/common';
import { CustomerAddressService } from './customer-address.service';
import { CustomerService } from './customer.service';
import { makeFakeCustomerDb } from './testing/fake-customer-db';

const STORE_A = 'store-a';
const STORE_B = 'store-b';

const addr = (n: number, extra: object = {}) => ({
  fullName: `Recipient ${n}`,
  phone: '03001234567',
  addressLine1: `House ${n}`,
  city: 'Karachi',
  country: 'PK',
  ...extra,
});

async function setup(options?: { locking?: boolean }) {
  const fake = makeFakeCustomerDb(options);
  const customers = new CustomerService(fake.db);
  const service = new CustomerAddressService(fake.db);
  const a = (await customers.create(STORE_A, { firstName: 'Alice' })).data;
  const b = (await customers.create(STORE_B, { firstName: 'Bob' })).data;
  return { ...fake, service, customers, alice: a.id, bob: b.id };
}

describe('CustomerAddressService - default address invariant', () => {
  it('H. the first address automatically becomes default (even when isDefault is omitted or false)', async () => {
    const { service, alice } = await setup();
    const first = await service.create(STORE_A, alice, addr(1) as any);
    expect(first.data.isDefault).toBe(true);

    const { service: s2, alice: a2 } = await setup();
    const explicit = await s2.create(STORE_A, a2, addr(1, { isDefault: false }) as any);
    expect(explicit.data.isDefault).toBe(true);
  });

  it('I. a second address does not replace the default unless requested', async () => {
    const { service, alice, defaultsOf } = await setup();
    const first = await service.create(STORE_A, alice, addr(1) as any);
    const second = await service.create(STORE_A, alice, addr(2) as any);

    expect(second.data.isDefault).toBe(false);
    expect(defaultsOf(alice).map((a) => a.id)).toEqual([first.data.id]);
  });

  it('J. creating with isDefault=true unsets the previous default', async () => {
    const { service, alice, defaultsOf } = await setup();
    await service.create(STORE_A, alice, addr(1) as any);
    const second = await service.create(STORE_A, alice, addr(2, { isDefault: true }) as any);

    expect(second.data.isDefault).toBe(true);
    expect(defaultsOf(alice).map((a) => a.id)).toEqual([second.data.id]);
  });

  it('J. PATCH isDefault=true on another address unsets the previous default', async () => {
    const { service, alice, defaultsOf } = await setup();
    const first = await service.create(STORE_A, alice, addr(1) as any);
    const second = await service.create(STORE_A, alice, addr(2) as any);

    const res = await service.update(STORE_A, alice, second.data.id, { isDefault: true });

    expect(res.data.isDefault).toBe(true);
    expect(defaultsOf(alice).map((a) => a.id)).toEqual([second.data.id]);
    const list = (await service.findAll(STORE_A, alice)).data;
    expect(list.find((a) => a.id === first.data.id)!.isDefault).toBe(false);
  });

  it('re-sending isDefault=true for the current default is a harmless no-op', async () => {
    const { service, alice, defaultsOf } = await setup();
    const first = await service.create(STORE_A, alice, addr(1) as any);
    await service.update(STORE_A, alice, first.data.id, { isDefault: true });
    expect(defaultsOf(alice)).toHaveLength(1);
  });

  it('rejects unsetting the default directly so a customer never has addresses but no default', async () => {
    const { service, alice } = await setup();
    const first = await service.create(STORE_A, alice, addr(1) as any);
    await expect(service.update(STORE_A, alice, first.data.id, { isDefault: false })).rejects.toThrow(BadRequestException);
  });

  it('a default on one customer never affects another customer\'s default', async () => {
    const { service, alice, customers, defaultsOf } = await setup();
    const carol = (await customers.create(STORE_A, { firstName: 'Carol' })).data.id;
    await service.create(STORE_A, carol, addr(9) as any);
    await service.create(STORE_A, alice, addr(1) as any);
    await service.create(STORE_A, alice, addr(2, { isDefault: true }) as any);

    expect(defaultsOf(carol)).toHaveLength(1);
    expect(defaultsOf(alice)).toHaveLength(1);
  });

  it('K. concurrent "make default" requests can never leave two defaults', async () => {
    const { service, alice, defaultsOf } = await setup();
    await service.create(STORE_A, alice, addr(1) as any);
    const second = (await service.create(STORE_A, alice, addr(2) as any)).data.id;
    const third = (await service.create(STORE_A, alice, addr(3) as any)).data.id;

    const results = await Promise.allSettled([
      service.update(STORE_A, alice, second, { isDefault: true }),
      service.update(STORE_A, alice, third, { isDefault: true }),
      service.create(STORE_A, alice, addr(4, { isDefault: true }) as any),
    ]);

    expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
    expect(defaultsOf(alice)).toHaveLength(1);
  });

  it('K. two simultaneous first-address creations yield exactly one default', async () => {
    const { service, alice, defaultsOf, addresses } = await setup();

    const results = await Promise.allSettled([
      service.create(STORE_A, alice, addr(1) as any),
      service.create(STORE_A, alice, addr(2) as any),
    ]);

    expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
    expect(addresses).toHaveLength(2);
    expect(defaultsOf(alice)).toHaveLength(1);
  });

  it('K. the row lock is what prevents it: without it the DB-level unique index trips', async () => {
    const { service, alice } = await setup({ locking: false });
    await service.create(STORE_A, alice, addr(1) as any);
    const second = (await service.create(STORE_A, alice, addr(2) as any)).data.id;
    const third = (await service.create(STORE_A, alice, addr(3) as any)).data.id;

    const results = await Promise.allSettled([
      service.update(STORE_A, alice, second, { isDefault: true }),
      service.update(STORE_A, alice, third, { isDefault: true }),
    ]);

    // Never silently two defaults: the partial unique index rejects the loser.
    expect(results.some((r) => r.status === 'rejected')).toBe(true);
  });

  it('locks the customer row (FOR UPDATE) before writing any address', async () => {
    const { service, alice, events } = await setup();
    await service.create(STORE_A, alice, addr(1) as any);
    expect(events).toEqual(['lock', 'address.create']);
  });
});

describe('CustomerAddressService - deletion', () => {
  async function seedThree() {
    const ctx = await setup();
    const a1 = (await ctx.service.create(STORE_A, ctx.alice, addr(1) as any)).data;
    const a2 = (await ctx.service.create(STORE_A, ctx.alice, addr(2) as any)).data;
    const a3 = (await ctx.service.create(STORE_A, ctx.alice, addr(3) as any)).data;
    return { ...ctx, a1, a2, a3 };
  }

  it('L. deleting a non-default address keeps the default', async () => {
    const { service, alice, a1, a2, defaultsOf, addresses } = await seedThree();
    await service.remove(STORE_A, alice, a2.id);

    expect(addresses).toHaveLength(2);
    expect(defaultsOf(alice).map((a) => a.id)).toEqual([a1.id]);
  });

  it('M. deleting the default promotes the oldest remaining address deterministically', async () => {
    const { service, alice, a1, a2, defaultsOf } = await seedThree();
    await service.remove(STORE_A, alice, a1.id);

    expect(defaultsOf(alice).map((a) => a.id)).toEqual([a2.id]);
  });

  it('M. promotion is by createdAt, then id (not list order or insertion accident)', async () => {
    const { service, alice, a1, a2, a3, addresses, defaultsOf } = await seedThree();
    const t = new Date(2030, 0, 1);
    addresses.find((a) => a.id === a2.id)!.createdAt = t;
    addresses.find((a) => a.id === a3.id)!.createdAt = t; // tie -> smaller id wins

    await service.remove(STORE_A, alice, a1.id);
    expect(defaultsOf(alice).map((a) => a.id)).toEqual([[a2.id, a3.id].sort()[0]]);
  });

  it('N. deleting the final address leaves the customer with none', async () => {
    const { service, customers, alice } = await setup();
    const only = (await service.create(STORE_A, alice, addr(1) as any)).data;

    await service.remove(STORE_A, alice, only.id);

    expect((await service.findAll(STORE_A, alice)).data).toEqual([]);
    expect((await customers.findOne(STORE_A, alice)).data.addresses).toEqual([]);
  });

  it('after deleting the default and re-adding, a new first address is default again', async () => {
    const { service, alice, defaultsOf } = await setup();
    const only = (await service.create(STORE_A, alice, addr(1) as any)).data;
    await service.remove(STORE_A, alice, only.id);
    const fresh = (await service.create(STORE_A, alice, addr(2) as any)).data;

    expect(defaultsOf(alice).map((a) => a.id)).toEqual([fresh.id]);
  });

  it('a missing address is NotFound', async () => {
    const { service, alice } = await setup();
    await expect(service.remove(STORE_A, alice, 'nope')).rejects.toThrow(NotFoundException);
  });
});

describe('CustomerAddressService - tenant isolation & integrity', () => {
  it('O. Store A cannot list, create, update or delete addresses of a Store B customer', async () => {
    const { service, bob, addresses } = await setup();
    const bobAddr = (await service.create(STORE_B, bob, addr(1) as any)).data;

    await expect(service.findAll(STORE_A, bob)).rejects.toThrow(NotFoundException);
    await expect(service.create(STORE_A, bob, addr(2) as any)).rejects.toThrow(NotFoundException);
    await expect(service.update(STORE_A, bob, bobAddr.id, { city: 'Hacked' })).rejects.toThrow(NotFoundException);
    await expect(service.remove(STORE_A, bob, bobAddr.id)).rejects.toThrow(NotFoundException);

    expect(addresses).toHaveLength(1);
    expect(addresses[0].city).toBe('Karachi');
  });

  it('O. a Store B address id cannot be reached through a Store A customer', async () => {
    const { service, alice, bob } = await setup();
    const bobAddr = (await service.create(STORE_B, bob, addr(1) as any)).data;

    await expect(service.update(STORE_A, alice, bobAddr.id, { city: 'Hacked' })).rejects.toThrow(NotFoundException);
    await expect(service.remove(STORE_A, alice, bobAddr.id)).rejects.toThrow(NotFoundException);
  });

  it('a foreign-store customer and a missing customer look identical', async () => {
    const { service, bob } = await setup();
    const foreign = await service.findAll(STORE_A, bob).catch((e) => e);
    const missing = await service.findAll(STORE_A, 'nope').catch((e) => e);
    expect(foreign.message).toBe(missing.message);
  });

  it('P. update never writes customerId (an address cannot be moved between customers)', async () => {
    const { service, alice, customers, db } = await setup();
    const carol = (await customers.create(STORE_A, { firstName: 'Carol' })).data.id;
    const a = (await service.create(STORE_A, alice, addr(1) as any)).data;

    await service.update(STORE_A, alice, a.id, { city: 'Lahore', customerId: carol } as any);

    const data = db.customerAddress.update.mock.calls[0][0].data;
    expect(data).not.toHaveProperty('customerId');
    expect((await service.findAll(STORE_A, carol)).data).toEqual([]);
    expect((await service.findAll(STORE_A, alice)).data[0].city).toBe('Lahore');
  });

  it('create takes customerId from the route, never the body', async () => {
    const { service, alice, bob, db } = await setup();
    await service.create(STORE_A, alice, { ...addr(1), customerId: bob } as any);
    expect(db.customerAddress.create.mock.calls[0][0].data.customerId).toBe(alice);
  });

  it('stores optional fields as null when blank and returns the full address shape', async () => {
    const { service, alice } = await setup();
    const res = await service.create(STORE_A, alice, addr(1, { addressLine2: '  ', label: '' }) as any);

    expect(res.data).toMatchObject({ addressLine2: null, label: null, stateProvince: null, postalCode: null, country: 'PK' });
    expect(Object.keys(res.data)).not.toContain('customerId');
  });

  it('PATCH can clear optional fields with null but leaves untouched fields alone', async () => {
    const { service, alice } = await setup();
    const a = (await service.create(STORE_A, alice, addr(1, { addressLine2: 'Flat 4', postalCode: '75500' }) as any)).data;

    const res = await service.update(STORE_A, alice, a.id, { addressLine2: null });
    expect(res.data).toMatchObject({ addressLine2: null, postalCode: '75500', city: 'Karachi' });
  });

  it('addresses keep working after the customer is deactivated (history is never blocked)', async () => {
    const { service, customers, alice } = await setup();
    await customers.update(STORE_A, alice, { isActive: false });
    await expect(service.create(STORE_A, alice, addr(1) as any)).resolves.toBeDefined();
  });
});
