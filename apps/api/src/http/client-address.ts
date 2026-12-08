import type { Request } from 'express';

/**
 * The client's address: Express derives `req.ip` from the `X-Forwarded-For` of exactly one trusted
 * hop, the `web` container (ADR 0020). Used for rate limits and the audit log, never logged.
 */
export function clientAddress(request: Request): string {
  return request.ip ?? request.socket.remoteAddress ?? 'unknown';
}
