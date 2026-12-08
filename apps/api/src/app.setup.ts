import type { NestExpressApplication } from '@nestjs/platform-express';
import { accessLog } from './http/access-log.js';
import { ProblemDetailsFilter } from './http/problem-details.filter.js';
import { privateNoCache, securityHeaders } from './http/security-headers.js';
import { createValidationPipe } from './http/validation.js';

/** Every route of the API lives below /api; the web app is served from the root. */
export const GLOBAL_PREFIX = 'api';

/**
 * The API runs behind exactly one reverse proxy: the `web` container, which forwards the client
 * address in `X-Forwarded-For` (ADR 0020). Trusting one hop makes `req.ip` that address and ignores
 * anything a client puts in front of it.
 */
export const TRUSTED_PROXY_HOPS = 1;

/** Application-wide settings, shared by main.ts and the tests so both run the same app. */
export function configureApp(app: NestExpressApplication): NestExpressApplication {
  app.setGlobalPrefix(GLOBAL_PREFIX);
  app.set('trust proxy', TRUSTED_PROXY_HOPS);
  app.disable('x-powered-by');
  app.use(securityHeaders, privateNoCache, accessLog);
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new ProblemDetailsFilter());
  return app;
}
