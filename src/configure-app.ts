import type { INestApplication } from '@nestjs/common';
import helmet from 'helmet';

// Shared by main.ts and the e2e tests, so that the tests exercise the same
// routes as the running application.
export function configureApp(app: INestApplication) {
  // security headers (nosniff, frame-ancestors, HSTS...); the API serves JSON
  // only, so the default policy fits
  app.use(helmet());
  // also applies to the Better Auth routes declared in AuthModule
  app.setGlobalPrefix('api');
  app.enableCors({
    // comma-separated list of allowed front-end origins; cross-origin requests
    // are refused when the variable is not set
    origin: process.env.CORS_ORIGIN?.split(',') ?? false,
    // required for the browser to send the session cookie
    credentials: true,
  });
}
