// Runs the e2e tests against a separate database, never the development one:
// DATABASE_URL_TEST, or the DATABASE_URL database with "_Test" appended
// (AtlasStudio → AtlasStudio_Test). Migrations are applied to it first.
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';

try {
  process.loadEnvFile();
} catch {
  // No .env: rely on the real environment.
}

const url = process.env.DATABASE_URL_TEST ?? process.env.DATABASE_URL?.replace(/database=([^;]+)/i, (_m, name) => `database=${name}_Test`);
const database = url && /database=([^;]+)/i.exec(url)?.[1];
if (!database || !/_Test$/i.test(database)) {
  console.error(`Refusing to run the e2e tests: the test database must end in "_Test" (got "${database ?? 'none'}"). Set DATABASE_URL or DATABASE_URL_TEST.`);
  process.exit(1);
}

const env = {
  ...process.env,
  DATABASE_URL: url,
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

console.log(`e2e database: ${database}`);
shell('npx prisma migrate deploy');
shell('npx prisma generate');
shell('npm run build -w @atlas/domain');
rmSync('dist-e2e', { recursive: true, force: true });
shell('npx tsc -p tsconfig.e2e.json');
node(['--test', '--test-concurrency=1', 'dist-e2e/test/**/*.e2e-spec.js']);
