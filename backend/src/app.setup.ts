import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { validationPipe } from './common/validation';
import { AppConfig } from './config';

/** Everything the app needs besides its modules; shared by main.ts and the e2e tests. */
export function configureApp(app: NestExpressApplication, config: AppConfig): void {
  app.setGlobalPrefix('api');
  app.enableCors({ origin: config.corsOrigins });
  // Avatars and cover photos travel as data URLs (already resized in the browser).
  app.useBodyParser('json', { limit: '5mb' });
  app.useGlobalPipes(validationPipe());

  const document = new DocumentBuilder()
    .setTitle('Atlas Studio API')
    .setDescription('Trips, scenarios, plans, expenses and accounts of Atlas Studio. Sign in with POST /api/auth/login, then use **Authorize** with the access token.')
    .setVersion('0.0.0')
    .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'Access token from /api/auth/register or /api/auth/login.' })
    .build();
  SwaggerModule.setup('api/docs', app, () => SwaggerModule.createDocument(app, document), {
    swaggerOptions: { persistAuthorization: true },
  });
}
