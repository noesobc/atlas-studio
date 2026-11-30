import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { startApp, TestApp } from './helpers';

const LIMIT = 5;

/** Each test signs in from its own address, so the counters of one never affect another. */
let lastIp = 0;
const newClient = () => ({ 'x-forwarded-for': `203.0.113.${++lastIp}` });

let counter = 0;
const newAccount = () => ({ name: 'Rate test', email: `rate${Date.now()}${counter++}@example.com`, password: 'correct horse battery' });

describe('rate limit on sign-in and registration', () => {
  let t: TestApp;
  // The real limit (scripts/e2e.mjs raises it for the other files), trusting the
  // local test client as a proxy so X-Forwarded-For sets the client's address.
  before(async () => (t = await startApp({ AUTH_RATE_LIMIT: String(LIMIT), AUTH_RATE_WINDOW: '60', TRUST_PROXY: 'loopback' })));
  after(() => t.close());

  it(`answers 429 tooManyAttempts after ${LIMIT} sign-in attempts from one address, even with the right password`, async () => {
    const client = newClient();
    const account = newAccount();
    assert.equal((await t.request('POST', '/auth/register', { body: account, headers: client })).status, 201);

    for (let i = 0; i < LIMIT; i++) {
      const res = await t.request('POST', '/auth/login', { body: { email: account.email, password: 'wrong password' }, headers: client });
      assert.equal(res.status, 401, `attempt ${i + 1}`);
      assert.equal(res.headers.get('x-ratelimit-limit'), String(LIMIT));
    }

    // The right password is refused too: 429 comes before the password is checked.
    const blocked = await t.request('POST', '/auth/login', { body: { email: account.email, password: account.password }, headers: client });
    assert.equal(blocked.status, 429);
    assert.deepEqual(blocked.body, {
      statusCode: 429,
      code: 'tooManyAttempts',
      message: 'Too many attempts from this address. Wait a minute and try again (see Retry-After).',
    });
    const retryAfter = Number(blocked.headers.get('retry-after'));
    assert.ok(retryAfter >= 1 && retryAfter <= 60, `Retry-After ${retryAfter}`);
  });

  it('limits registration the same way', async () => {
    const client = newClient();
    for (let i = 0; i < LIMIT; i++) {
      assert.equal((await t.request('POST', '/auth/register', { body: newAccount(), headers: client })).status, 201, `attempt ${i + 1}`);
    }
    const blocked = await t.request('POST', '/auth/register', { body: newAccount(), headers: client });
    assert.equal(blocked.status, 429);
    assert.equal(blocked.body.code, 'tooManyAttempts');
  });

  it('counts invalid requests too, since the limit is checked before validation', async () => {
    const client = newClient();
    for (let i = 0; i < LIMIT; i++) {
      assert.equal((await t.request('POST', '/auth/login', { body: {}, headers: client })).status, 400);
    }
    assert.equal((await t.request('POST', '/auth/login', { body: {}, headers: client })).status, 429);
  });

  it('counts sign-in and registration apart, and per address', async () => {
    const client = newClient();
    const account = newAccount();
    assert.equal((await t.request('POST', '/auth/register', { body: account, headers: client })).status, 201);
    const credentials = { email: account.email, password: account.password };
    for (let i = 0; i < LIMIT; i++) await t.request('POST', '/auth/login', { body: { email: account.email, password: 'nope' }, headers: client });
    assert.equal((await t.request('POST', '/auth/login', { body: credentials, headers: client })).status, 429);

    // Registration from the same address still works…
    assert.equal((await t.request('POST', '/auth/register', { body: newAccount(), headers: client })).status, 201);
    // …and so does signing in from another one.
    assert.equal((await t.request('POST', '/auth/login', { body: credentials, headers: newClient() })).status, 200);
  });

  it('does not limit the other routes', async () => {
    const client = newClient();
    const res = await t.request('POST', '/auth/register', { body: newAccount(), headers: client });
    for (let i = 0; i < LIMIT * 2; i++) {
      assert.equal((await t.request('GET', '/auth/me', { token: res.body.accessToken, headers: client })).status, 200);
    }
    assert.equal((await t.request('GET', '/health', { headers: client })).headers.get('x-ratelimit-limit'), null);
  });
});

describe('security headers and Swagger outside production', () => {
  let t: TestApp;
  before(async () => (t = await startApp({ NODE_ENV: 'development' })));
  after(() => t.close());

  it('sends Helmet headers, with a policy that loads nothing on API responses', async () => {
    const res = await t.request('GET', '/health');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-security-policy'), "default-src 'none';frame-ancestors 'none'");
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
    assert.match(res.headers.get('strict-transport-security') ?? '', /max-age=\d+/);
    assert.equal(res.headers.get('x-powered-by'), null);
  });

  it('keeps CORS working for the app', async () => {
    const res = await t.request('GET', '/health', { headers: { origin: 'http://localhost:4200' } });
    assert.equal(res.headers.get('access-control-allow-origin'), 'http://localhost:4200');
  });

  it('serves Swagger UI with a policy that lets it load its own scripts and styles', async () => {
    const page = await t.request('GET', '/docs');
    assert.equal(page.status, 200);
    assert.match(String(page.body), /Swagger UI/);
    const csp = page.headers.get('content-security-policy') ?? '';
    assert.match(csp, /script-src 'self'/);
    assert.match(csp, /style-src 'self' https: 'unsafe-inline'/);
    assert.equal((await t.request('GET', '/docs-json')).status, 200);
  });
});

describe('Swagger in production', () => {
  let t: TestApp;
  before(async () => (t = await startApp({ NODE_ENV: 'production' })));
  after(() => t.close());

  it('is not served', async () => {
    assert.equal((await t.request('GET', '/docs')).status, 404);
    assert.equal((await t.request('GET', '/docs-json')).status, 404);
  });

  it('still sends the security headers', async () => {
    const res = await t.request('GET', '/health');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-security-policy'), "default-src 'none';frame-ancestors 'none'");
  });
});
