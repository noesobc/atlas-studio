import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { loadConfig } from '../src/config';
import { PrismaService } from '../src/prisma/prisma.service';

export interface Response<T = any> {
  status: number;
  body: T;
  headers: Headers;
}

export interface RequestOptions {
  token?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

export interface TestApp {
  app: NestExpressApplication;
  prisma: PrismaService;
  request<T = any>(method: string, path: string, options?: RequestOptions): Promise<Response<T>>;
  close(): Promise<void>;
}

/**
 * Starts the real app on a free port against the test database (scripts/e2e.mjs
 * sets DATABASE_URL) and empties it: deleting the users removes everything else.
 *
 * `env` overrides settings for this app and the rest of the file: each test
 * file runs in its own process.
 */
export async function startApp(env: Record<string, string> = {}): Promise<TestApp> {
  // scripts/e2e.mjs checks the test database and names it in E2E_DATABASE: anything else is never emptied.
  const target = databaseTarget(process.env.DATABASE_URL ?? '');
  if (!process.env.E2E_DATABASE || target !== process.env.E2E_DATABASE) {
    throw new Error(`e2e tests only run against the test database chosen by npm run test:e2e (got "${target ?? 'none'}").`);
  }
  Object.assign(process.env, env);

  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ['error'] });
  configureApp(app, loadConfig());
  await app.listen(0);
  const base = `${await app.getUrl()}/api`;
  const prisma = app.get(PrismaService);
  await prisma.user.deleteMany();

  return {
    app,
    prisma,
    async request(method, path, { token, body, headers } = {}) {
      const res = await fetch(base + path, {
        method,
        headers: {
          ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          ...headers,
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const text = await res.text();
      const json = text && res.headers.get('content-type')?.includes('json');
      return { status: res.status, body: json ? JSON.parse(text) : text || undefined, headers: res.headers };
    },
    close: () => app.close(),
  };
}

/** "host:port/database" of a PostgreSQL URL, without Neon's "-pooler" (same rule as scripts/database-target.mjs). */
function databaseTarget(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'postgresql:' && parsed.protocol !== 'postgres:') return null;
    const [first, ...rest] = parsed.hostname.toLowerCase().split('.');
    const database = decodeURIComponent(parsed.pathname.replace(/^\//, '')) || 'postgres';
    return `${[first.replace(/-pooler$/, ''), ...rest].join('.')}:${parsed.port || '5432'}/${database}`;
  } catch {
    return null;
  }
}

let counter = 0;

/** Registers a new account and returns its token and user. */
export async function register(t: TestApp, name = 'Test user', password = 'correct horse battery') {
  const email = `user${Date.now()}${counter++}@example.com`;
  const res = await t.request('POST', '/auth/register', { body: { name, email, password } });
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { token: res.body.accessToken as string, user: res.body.user, email, password };
}
