// Runs the real-PostgreSQL suites (*.postgres.spec.ts) one at a time: they
// compare whole-table counts before and after, so they must not run in parallel.
// DATABASE_URL must point at a disposable local database whose name contains
// "test"; anything else is refused by src/database/testing/postgres-tests.ts.
import { spawnSync } from 'node:child_process';

const flags = [
  'RUN_PHASE9_DB_TESTS',
  'RUN_PHASE10_DB_TESTS',
  'RUN_PHASE11_DB_TESTS',
  'RUN_OWNER_ONBOARDING_DB_TESTS',
  'RUN_TENANT_ISOLATION_DB_TESTS',
];
const env = { ...process.env };
for (const flag of flags) env[flag] = '1';

const result = spawnSync(
  'npx',
  ['jest', '--ci', '--runInBand', '--forceExit', 'postgres', ...process.argv.slice(2)],
  { stdio: 'inherit', env, shell: process.platform === 'win32' },
);
process.exit(result.status ?? 1);
