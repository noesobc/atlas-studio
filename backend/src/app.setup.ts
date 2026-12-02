import type { NextFunction, Request, Response } from 'express';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { validationPipe } from './common/validation';
import { AppConfig } from './config';
import { isApiPath, loadWebApp, serveWebApp, WebApp, webAppDirectives } from './web-app';

const DOCS_PATH = 'api/docs';

/** Everything the app needs besides its modules; shared by main.ts and the e2e tests. */
export function configureApp(app: NestExpressApplication, config: AppConfig): void {
  // Behind a reverse proxy, the client's IP (used by the sign-in rate limit) comes from X-Forwarded-For.
  app.set('trust proxy', config.trustProxy);
  const web = loadWebApp(config.webAppDir);
  useSecurityHeaders(app, !config.production, web);
  // The built frontend on the same origin (production): /api stays the API.
  if (web) serveWebApp(app, web);

  app.setGlobalPrefix('api');
  app.enableCors({ origin: config.corsOrigins });
  // Avatars and cover photos travel as data URLs (already resized in the browser).
  app.useBodyParser('json', { limit: '5mb' });
  app.useGlobalPipes(validationPipe());

  if (!config.production) setUpSwagger(app);
}

/**
 * Helmet's security headers on every response, with a Content-Security-Policy
 * for each kind of response:
 * - the API only returns JSON, so nothing may load or frame it;
 * - Swagger UI (development only) gets Helmet's default policy, which allows
 *   its own scripts, styles and images;
 * - the app's pages (when the built frontend is served) get a policy for what
 *   the app loads: see webAppDirectives.
 *
 * Referrer-Policy: `no-referrer` (Helmet's default) for the API and Swagger.
 * The app's pages use `strict-origin-when-cross-origin`: OpenStreetMap's tile
 * and Nominatim servers require a Referer from web apps and block requests
 * without one ("Access blocked"). Other sites only see the app's origin, never
 * its paths (trip ids) or query strings.
 */
function useSecurityHeaders(app: NestExpressApplication, withDocs: boolean, web: WebApp | null): void {
  const api = helmet({ contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } } });
  const docs = helmet();
  // No upgrade-insecure-requests: the app only loads relative URLs and https hosts (Render serves it over
  // HTTPS), and the directive would break running the production build on http://localhost.
  const page = web
    ? helmet({
        contentSecurityPolicy: { useDefaults: true, directives: { ...webAppDirectives(web), upgradeInsecureRequests: null } },
        referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      })
    : api;
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (withDocs && req.path.startsWith(`/${DOCS_PATH}`)) return docs(req, res, next);
    return (isApiPath(req.path) ? api : page)(req, res, next);
  });
}

/** Swagger UI at /api/docs and the OpenAPI document at /api/docs-json; not served in production. */
function setUpSwagger(app: NestExpressApplication): void {
  const document = new DocumentBuilder()
    .setTitle('Atlas Studio API')
    .setDescription('Trips, scenarios, plans, expenses and accounts of Atlas Studio. Sign in with POST /api/auth/login, then use **Authorize** with the access token.')
    .setVersion('0.0.0')
    .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'Access token from /api/auth/register or /api/auth/login.' })
    .build();
  SwaggerModule.setup(DOCS_PATH, app, () => SwaggerModule.createDocument(app, document), {
    swaggerOptions: { persistAuthorization: true },
  });
}
