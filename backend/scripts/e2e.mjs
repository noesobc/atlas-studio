// Runs the e2e tests against the test database only (Neon's "test" branch):
// TEST_DATABASE_URL (pooled, for the app) and TEST_DIRECT_URL (direct, for the
// migrations). It refuses to start unless both name the same database and that
// database is not the development one (DATABASE_URL / DIRECT_URL).
// Migrations are applied to it first.
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { databaseTarget } from './database-target.mjs';

try {
  process.loadEnvFile();
} catch {
  // No .env: rely on the real environment.
}

function refuse(reason) {
  console.error(`Refusing to run the e2e tests: ${reason} (see backend/.env.example).`);
  process.exit(1);
}

const pooled = process.env.TEST_DATABASE_URL;
const direct = process.env.TEST_DIRECT_URL;
if (!pooled || !direct) refuse('set TEST_DATABASE_URL and TEST_DIRECT_URL to the test branch');

const target = databaseTarget(pooled);
if (!target) refuse('TEST_DATABASE_URL is not a PostgreSQL connection string');
if (databaseTarget(direct) !== target) refuse('TEST_DATABASE_URL and TEST_DIRECT_URL point at different databases');
if (databaseTarget(direct, { keepPooler: true }) !== databaseTarget(direct)) refuse('TEST_DIRECT_URL must be the direct connection (no "-pooler" in the host)');
for (const name of ['DATABASE_URL', 'DIRECT_URL']) {
  const value = process.env[name];
  if (value && databaseTarget(value) === target) refuse(`the test database is the development one (${name})`);
}

const env = {
  ...process.env,
  DATABASE_URL: pooled,
  DIRECT_URL: direct,
  // test/helpers.ts checks that the app talks to this database before emptying it.
  E2E_DATABASE: target,
  // Tokens signed in the tests never mix with the development ones.
  JWT_SECRET: 'e2e-only-secret-not-used-anywhere-else-0123456789',
  JWT_EXPIRES_IN: '15m',
  // Every test signs up from 127.0.0.1; test/security.e2e-spec.ts sets the real limit for itself.
  AUTH_RATE_LIMIT: '10000',
  NODE_ENV: 'test',
  PRISMA_HIDE_UPDATE_MESSAGE: 'true',
};

function check(result) {
  if (result.status !== 0) process.exit(result.status ?? 1);
}

/** npm and npx are .cmd scripts on Windows, so they run through a shell (fixed command lines, no user input). */
const shell = (commandLine) => check(spawnSync(commandLine, { env, stdio: 'inherit', shell: true }));
const node = (args) => check(spawnSync(process.execPath, args, { env, stdio: 'inherit' }));

console.log(`e2e database: ${target}`);
shell('npx prisma migrate deploy');
shell('npx prisma generate');
shell('npm run build -w @atlas/domain');
rmSync('dist-e2e', { recursive: true, force: true });
shell('npx tsc -p tsconfig.e2e.json');
node(['--test', '--test-concurrency=1', 'dist-e2e/test/**/*.e2e-spec.js']);
