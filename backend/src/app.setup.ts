import type { NextFunction, Request, Response } from 'express';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { validationPipe } from './common/validation';
import { AppConfig } from './config';

const DOCS_PATH = 'api/docs';

/** Everything the app needs besides its modules; shared by main.ts and the e2e tests. */
export function configureApp(app: NestExpressApplication, config: AppConfig): void {
  // Behind a reverse proxy, the client's IP (used by the sign-in rate limit) comes from X-Forwarded-For.
  app.set('trust proxy', config.trustProxy);
  useSecurityHeaders(app, !config.production);

  app.setGlobalPrefix('api');
  app.enableCors({ origin: config.corsOrigins });
  // Avatars and cover photos travel as data URLs (already resized in the browser).
  app.useBodyParser('json', { limit: '5mb' });
  app.useGlobalPipes(validationPipe());

  if (!config.production) setUpSwagger(app);
}

/**
 * Helmet's security headers on every response. The API only returns JSON, so
 * its Content-Security-Policy allows nothing to load or frame it. Swagger UI
 * (development only) gets Helmet's default policy instead, which allows its
 * own scripts, styles and images.
 */
function useSecurityHeaders(app: NestExpressApplication, withDocs: boolean): void {
  const api = helmet({ contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } } });
  const docs = helmet();
  app.use((req: Request, res: Response, next: NextFunction) => (withDocs && req.path.startsWith(`/${DOCS_PATH}`) ? docs : api)(req, res, next));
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
