import type { ThrottlerModuleOptions } from '@nestjs/throttler';

/**
 * Global default for every route, per client address (ADR 0020): generous enough for the web app,
 * low enough to slow down floods and scripted guessing. Sign-in, setup and new pre-sessions have
 * stricter per-route and per-account limits on top, counted in PostgreSQL (`RATE_LIMITS`).
 */
export const GLOBAL_RATE_LIMIT = { ttl: 60_000, limit: 300 } as const;

/**
 * The counters live in the API process: FinTrack runs as a single API instance. The client address
 * is `req.ip`, which Express derives from `X-Forwarded-For` of exactly one trusted proxy
 * (app.setup.ts).
 */
export const rateLimitOptions: ThrottlerModuleOptions = {
  // The name 'default' keeps the plain Retry-After header (other names add a suffix).
  throttlers: [{ name: 'default', ...GLOBAL_RATE_LIMIT }],
};
