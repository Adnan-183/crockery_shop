/**
 * Gate for the *.postgres.spec.ts suites. They create and delete real rows, so
 * they only run when their RUN_* flag is "1" AND DATABASE_URL points at a
 * disposable local database: a local host (or the CI service container,
 * host "postgres") and a database name containing "test". Anything else, such
 * as a developer .env that holds the production URL, fails loudly instead of
 * writing to it.
 */
const LOCAL_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  '[::1]',
  '::1',
  'postgres',
]);

export function unsafeTestDatabaseReason(
  databaseUrl: string | undefined,
): string | null {
  if (!databaseUrl) return 'DATABASE_URL is not set';
  let url: URL;
  try {
    url = new URL(databaseUrl);
  } catch {
    return 'DATABASE_URL is not a valid URL';
  }
  if (!LOCAL_HOSTS.has(url.hostname)) {
    return `DATABASE_URL host "${url.hostname}" is not a local test database`;
  }
  const name = decodeURIComponent(url.pathname.slice(1));
  if (!/test/i.test(name)) {
    return `database "${name}" doesn't look disposable (its name must contain "test")`;
  }
  return null;
}

export function describePostgresSuite(flag: string): jest.Describe {
  if (process.env[flag] !== '1') return describe.skip;
  const reason = unsafeTestDatabaseReason(process.env.DATABASE_URL);
  if (reason) {
    throw new Error(
      `${flag}=1 refused: ${reason}. Point DATABASE_URL at a throwaway local database, e.g. postgresql://localhost:5432/ecommerce_test.`,
    );
  }
  return describe;
}
