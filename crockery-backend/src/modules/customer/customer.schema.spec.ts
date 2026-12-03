import { readFileSync } from 'fs';
import { join } from 'path';

const schema = readFileSync(
  join(process.cwd(), 'prisma/schema.prisma'),
  'utf8',
);
const model = (name: string) =>
  schema.match(new RegExp(`model ${name} \\{[\\s\\S]*?\\n\\}`))![0];
const migration = readFileSync(
  join(
    process.cwd(),
    'prisma/migrations/20260919010000_add_store_customers/migration.sql',
  ),
  'utf8',
);

describe('Customer schema', () => {
  it('A. a Customer belongs to exactly one Store (required storeId with a Store relation)', () => {
    const customer = model('Customer');
    expect(customer).toMatch(/storeId\s+String\n/);
    expect(customer).toMatch(/store\s+Store\s+@relation\(fields: \[storeId\]/);
    expect(customer).toMatch(/@@index\(\[storeId\]\)/);
  });

  it('email and phone are optional and unique only within a store (never global)', () => {
    const customer = model('Customer');
    expect(customer).toMatch(/email\s+String\?/);
    expect(customer).toMatch(/phone\s+String\?/);
    expect(customer).toMatch(/@@unique\(\[storeId, email\]\)/);
    expect(customer).toMatch(/@@unique\(\[storeId, phone\]\)/);
    expect(customer).not.toMatch(/email\s+String\??\s+@unique/);
    expect(customer).not.toMatch(/phone\s+String\??\s+@unique/);
  });

  it('customers carry no credentials, sessions or guest markers', () => {
    const customer = model('Customer');
    expect(customer).not.toMatch(
      /password|passwordHash|token|session|isGuest|otp/i,
    );
  });

  it('addresses hang off a Customer with cascade and have no storeId of their own', () => {
    const address = model('CustomerAddress');
    expect(address).toMatch(
      /customer\s+Customer\s+@relation\([^)]*onDelete: Cascade\)/,
    );
    expect(address).not.toMatch(/storeId/);
    expect(address).toMatch(/country\s+String\n/);
    expect(address).not.toMatch(/country\s+String\s+@default/);
  });

  it('the migration enforces one default address per customer with a partial unique index', () => {
    expect(migration).toMatch(
      /CREATE UNIQUE INDEX "customer_address_customerId_default_key" ON "customer_address"\("customerId"\) WHERE "isDefault" = true/,
    );
  });

  it('V. the migration is additive and does not touch admin/auth tables or existing data', () => {
    expect(migration).not.toMatch(/DROP |TRUNCATE|DELETE FROM/i);
    expect(migration).not.toMatch(
      /ALTER TABLE "(user|role|permission|session|store_user|cart|order|order_item|payment)"/,
    );
    expect(migration).not.toMatch(/INSERT INTO/i);
  });

  it('V. User, Role, Permission, Session and StoreUser have no Customer relation', () => {
    for (const name of ['User', 'Role', 'Permission', 'Session', 'StoreUser']) {
      expect(model(name)).not.toMatch(/Customer/);
    }
  });

  it('Phase 10 keeps nullable Store/Customer ownership on Cart and Order', () => {
    const cart = model('Cart');
    expect(cart).toMatch(/storeId\s+String\?/);
    expect(cart).toMatch(/customerId\s+String\?/);
    expect(cart).toMatch(/customer\s+Customer\?/);

    const order = model('Order');
    expect(order).toMatch(/storeId\s+String\?/);
    expect(order).toMatch(/customerId\s+String\?/);
    expect(order).toMatch(/customer\s+Customer\?/);

    for (const name of ['OrderItem', 'Payment']) {
      expect(model(name)).not.toMatch(/Customer|storeId/);
    }
  });
});
