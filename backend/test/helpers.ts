import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { loadConfig } from '../src/config';
import { PrismaService } from '../src/prisma/prisma.service';

export interface Response<T = any> {
  status: number;
  body: T;
}

export interface TestApp {
  app: NestExpressApplication;
  prisma: PrismaService;
  request<T = any>(method: string, path: string, options?: { token?: string; body?: unknown }): Promise<Response<T>>;
  close(): Promise<void>;
}

/**
 * Starts the real app on a free port against the test database (scripts/e2e.mjs
 * sets DATABASE_URL) and empties it: deleting the users removes everything else.
 */
export async function startApp(): Promise<TestApp> {
  const database = /database=([^;]+)/i.exec(process.env.DATABASE_URL ?? '')?.[1] ?? '';
  if (!/_Test$/i.test(database)) throw new Error(`e2e tests only run against a *_Test database (got "${database}"). Use npm run test:e2e.`);

  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ['error'] });
  configureApp(app, loadConfig());
  await app.listen(0);
  const base = `${await app.getUrl()}/api`;
  const prisma = app.get(PrismaService);
  await prisma.user.deleteMany();

  return {
    app,
    prisma,
    async request(method, path, { token, body } = {}) {
      const res = await fetch(base + path, {
        method,
        headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const text = await res.text();
      return { status: res.status, body: text ? JSON.parse(text) : undefined };
    },
    close: () => app.close(),
  };
}

let counter = 0;

/** Registers a new account and returns its token and user. */
export async function register(t: TestApp, name = 'Test user', password = 'correct horse battery') {
  const email = `user${Date.now()}${counter++}@example.com`;
  const res = await t.request('POST', '/auth/register', { body: { name, email, password } });
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { token: res.body.accessToken as string, user: res.body.user, email, password };
}
