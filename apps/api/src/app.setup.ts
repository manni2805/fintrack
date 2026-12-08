import type { INestApplication } from '@nestjs/common';

/** Every route of the API lives below /api; the web app is served from the root. */
export const GLOBAL_PREFIX = 'api';

/** Application-wide settings, shared by main.ts and the tests so both run the same app. */
export function configureApp<T extends INestApplication>(app: T): T {
  app.setGlobalPrefix(GLOBAL_PREFIX);
  return app;
}
