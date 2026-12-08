import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

const logger = new Logger('Http');

/** Successful health checks (Docker polls them) would drown the log. */
const QUIET_ROUTES: ReadonlySet<string> = new Set(['/api/health']);

/**
 * One log record per request with an allow-list of fields: method, route pattern (no IDs, no query
 * string), status and duration. Headers, cookies, bodies and client addresses are never logged.
 */
export function accessLog(request: Request, response: Response, next: NextFunction): void {
  const start = process.hrtime.bigint();
  response.on('finish', () => {
    const route = routePattern(request);
    if (route !== null && QUIET_ROUTES.has(route) && response.statusCode < 400) return;
    logger.log('request', {
      method: request.method,
      route,
      status: response.statusCode,
      durationMs: Number((process.hrtime.bigint() - start) / 1_000_000n),
    });
  });
  next();
}

/**
 * The matched route (e.g. `/api/households/:id`), or `null` if no route matched (Nest's catch-all
 * `*path` route that answers 404).
 */
function routePattern(request: Request): string | null {
  const route: unknown = (request as { route?: { path?: unknown } }).route?.path;
  return typeof route === 'string' && !route.startsWith('*') ? route : null;
}
