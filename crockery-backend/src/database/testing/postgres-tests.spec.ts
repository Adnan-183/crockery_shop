import {
  describePostgresSuite,
  unsafeTestDatabaseReason,
} from './postgres-tests';

describe('describePostgres (guard for the real-database suites)', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it.each([
    'postgresql://ci:ci@localhost:5432/ecommerce_test',
    'postgresql://127.0.0.1/ecommerce_ci_test',
    'postgresql://postgres:postgres@postgres:5432/ecommerce_test',
  ])('accepts a local throwaway database: %s', (url) => {
    expect(unsafeTestDatabaseReason(url)).toBeNull();
  });

  it.each([
    [undefined, /not set/],
    ['not a url', /not a valid URL/],
    [
      'postgres://user:pw@pooled.db.prisma.io:5432/postgres?sslmode=require',
      /pooled\.db\.prisma\.io/,
    ],
    ['postgresql://localhost:5432/ecommerce', /must contain "test"/],
  ])('refuses %s', (url, message) => {
    expect(unsafeTestDatabaseReason(url)).toMatch(message);
  });

  it('skips when the suite is not enabled, whatever the database', () => {
    delete process.env.RUN_X_DB_TESTS;
    process.env.DATABASE_URL = 'postgres://u:p@pooled.db.prisma.io/postgres';
    expect(describePostgresSuite('RUN_X_DB_TESTS')).toBe(describe.skip);
  });

  it('throws instead of running against a remote database, without echoing credentials', () => {
    process.env.RUN_X_DB_TESTS = '1';
    process.env.DATABASE_URL =
      'postgres://user:s3cret@pooled.db.prisma.io/postgres';
    expect(() => describePostgresSuite('RUN_X_DB_TESTS')).toThrow(/refused/);
    expect(() => describePostgresSuite('RUN_X_DB_TESTS')).not.toThrow(/s3cret/);
  });

  it('runs when enabled on a local test database', () => {
    process.env.RUN_X_DB_TESTS = '1';
    process.env.DATABASE_URL = 'postgresql://localhost/ecommerce_test';
    expect(describePostgresSuite('RUN_X_DB_TESTS')).toBe(describe);
  });
});
