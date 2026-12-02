import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { startApp, type TestApp } from './helpers';

const LOADER = "document.querySelectorAll('link[data-beasties-media]').forEach(function(l){l.media='all'})";
const INDEX = `<!doctype html><html><head><link rel="stylesheet" href="styles-WKTJAAU7.css"></head><body><app-root></app-root><script src="main-TEBVPHDH.js" type="module"></script><script>${LOADER}</script></body></html>`;

/** The built frontend served by the API on the same origin, as on Render. */
describe('web app on the same origin', () => {
  let t: TestApp;
  let dir: string;

  before(async () => {
    // A small build like Angular's: index.csr.html (SSR configured, every route on the client), hashed files, assets.
    dir = mkdtempSync(join(tmpdir(), 'atlas-web-'));
    writeFileSync(join(dir, 'index.csr.html'), INDEX);
    writeFileSync(join(dir, 'main-TEBVPHDH.js'), 'console.log("app")');
    mkdirSync(join(dir, 'assets', 'i18n'), { recursive: true });
    writeFileSync(join(dir, 'assets', 'i18n', 'en.json'), '{"hello":"Hello"}');
    t = await startApp({ NODE_ENV: 'production', WEB_APP_DIR: dir });
  });
  after(async () => {
    await t.close();
    rmSync(dir, { recursive: true, force: true });
  });

  // t.request is rooted at /api; pages and files are fetched from the origin itself.
  const page = async (path: string, method = 'GET') => {
    const res = await fetch(`${await t.app.getUrl()}${path}`, { method });
    return { status: res.status, headers: res.headers, type: res.headers.get('content-type') ?? '', cache: res.headers.get('cache-control') ?? '', csp: res.headers.get('content-security-policy') ?? '', body: await res.text() };
  };

  it('opens the app at / and at any route of it, so reloading /trips/… works', async () => {
    for (const path of ['/', '/trips', '/trips/trp_123/studio', '/settings?tab=profile']) {
      const res = await page(path);
      assert.equal(res.status, 200, path);
      assert.match(res.type, /text\/html/, path);
      assert.equal(res.body, INDEX, path);
      assert.equal(res.cache, 'no-cache', path);
    }
  });

  it('serves the files: hashed ones cached for a year, the rest revalidated', async () => {
    const main = await page('/main-TEBVPHDH.js');
    assert.equal(main.status, 200);
    assert.equal(main.cache, 'public, max-age=31536000, immutable');
    const texts = await page('/assets/i18n/en.json');
    assert.equal(texts.status, 200);
    assert.equal(texts.cache, 'no-cache');
    // A file that is not there stays a 404, not the app.
    const missing = await page('/chunk-MISSING1.js');
    assert.equal(missing.status, 404);
    assert.notEqual(missing.body, INDEX);
  });

  it('keeps /api for the API: JSON, its own 404s, and no Swagger in production', async () => {
    const health = await page('/api/health');
    assert.match(health.type, /application\/json/);
    for (const path of ['/api/nothing-here', '/api/docs', '/api/docs-json', '/api']) {
      const res = await page(path);
      assert.equal(res.status, 404, path);
      assert.match(res.type, /application\/json/, path);
      assert.notEqual(res.body, INDEX, path);
    }
  });

  it('gives the pages a policy for what the app loads, and keeps the strict one for the API', async () => {
    const csp = (await page('/trips')).csp;
    const hash = `'sha256-${createHash('sha256').update(LOADER).digest('base64')}'`;
    assert.match(csp, new RegExp(`script-src 'self' ${hash.replace(/[+/]/g, (c) => `\\${c}`)}`), 'the inline loader is allowed by its hash only');
    assert.doesNotMatch(csp, /script-src[^;]*'unsafe-inline'/);
    for (const source of ['https://fonts.gstatic.com', "frame-ancestors 'none'"]) {
      assert.ok(csp.includes(source), source);
    }
    // Stadia Maps: tiles as images; its API (place search) and the tile host (reading why a tile failed) as connections.
    assert.match(csp, /img-src [^;]*https:\/\/tiles\.stadiamaps\.com/);
    assert.match(csp, /connect-src [^;]*https:\/\/api\.stadiamaps\.com/);
    assert.match(csp, /connect-src [^;]*https:\/\/tiles\.stadiamaps\.com/);
    // OpenStreetMap's tile server and Nominatim are no longer used.
    assert.doesNotMatch(csp, /openstreetmap/);
    assert.doesNotMatch(csp, /upgrade-insecure-requests/);
    assert.equal((await page('/api/health')).csp, "default-src 'none';frame-ancestors 'none'");
  });

  it('lets the pages send their origin as Referer (Stadia Maps authenticates by domain), and keeps the API at no-referrer', async () => {
    for (const path of ['/', '/trips/trp_123/studio']) {
      assert.equal((await page(path)).headers.get('referrer-policy'), 'strict-origin-when-cross-origin', path);
    }
    for (const path of ['/api/health', '/api/nothing-here']) {
      assert.equal((await page(path)).headers.get('referrer-policy'), 'no-referrer', path);
    }
    // Files keep the pages' policy (stylesheets may load fonts).
    assert.equal((await page('/main-TEBVPHDH.js')).headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  });

  it('answers other methods on app routes with 404, not the page', async () => {
    const res = await page('/trips', 'POST');
    assert.equal(res.status, 404);
    assert.notEqual(res.body, INDEX);
  });
});
