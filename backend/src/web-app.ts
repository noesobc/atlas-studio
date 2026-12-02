import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { Logger } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';

/** The built app's entry page. With SSR configured but every route rendered on the client, Angular names it index.csr.html. */
const INDEX_FILES = ['index.html', 'index.csr.html'];

/** Files whose name carries a content hash (main-TEBVPHDH.js, chunk-…, media/marker-icon-2V3QKKVC.png) never change. */
const HASHED = /-[A-Za-z0-9_-]{8}\.[a-z0-9]+$/;

export interface WebApp {
  dir: string;
  index: string;
  /** CSP sources for the inline scripts of the index page (Angular's stylesheet loader). */
  scriptHashes: string[];
}

/** Reads the built app, or null when there is none (the API then runs alone). */
export function loadWebApp(dir: string | null): WebApp | null {
  if (!dir) return null;
  const file = INDEX_FILES.map((name) => join(dir, name)).find((path) => existsSync(path));
  if (!file) {
    new Logger('WebApp').warn(`No built frontend in ${dir}: serving the API only. Run npm run build -w @atlas/frontend.`);
    return null;
  }
  const index = readFileSync(file, 'utf8');
  const scriptHashes = [...index.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(([, code]) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`);
  return { dir, index, scriptHashes };
}

/**
 * Serves the built frontend next to the API, on the same origin:
 * - its files, with a year-long cache for the ones named by content hash and
 *   revalidation for the rest (index, translations, fonts);
 * - index.html for any other GET that is not under /api and does not look like
 *   a file, so reloading /trips/… opens the app on that route. Missing files
 *   (`/old-chunk.js`) and anything under /api keep their 404.
 */
export function serveWebApp(app: NestExpressApplication, web: WebApp): void {
  app.useStaticAssets(web.dir, {
    index: false,
    setHeaders: (res, path) => res.setHeader('Cache-Control', HASHED.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache'),
  });
  app.use((req: Request, res: Response, next: NextFunction) => {
    const isPage = (req.method === 'GET' || req.method === 'HEAD') && !isApiPath(req.path) && !extname(req.path);
    if (!isPage) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.type('html').send(web.index);
  });
}

export function isApiPath(path: string): boolean {
  return path === '/api' || path.startsWith('/api/');
}

/**
 * Content-Security-Policy of the app's pages: its own files, the inline scripts
 * of its index (by hash), Google Fonts, Stadia Maps (tiles and place search),
 * and images as data URLs (photos) or blobs (PDF export). Styles allow inline
 * ones: Angular adds component styles in <style> elements.
 */
export function webAppDirectives(web: WebApp): Record<string, string[]> {
  return {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'", ...web.scriptHashes],
    styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
    fontSrc: ["'self'", 'https://fonts.gstatic.com'],
    // Stadia Maps: tiles are images; the place search calls its API, and a failed tile is fetched
    // again to read why (quota, domain) so the map can say so.
    imgSrc: ["'self'", 'data:', 'blob:', 'https://tiles.stadiamaps.com'],
    connectSrc: ["'self'", 'https://api.stadiamaps.com', 'https://tiles.stadiamaps.com'],
    objectSrc: ["'none'"],
    baseUri: ["'self'"],
    formAction: ["'self'"],
    frameAncestors: ["'none'"],
  };
}
