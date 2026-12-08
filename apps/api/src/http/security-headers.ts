import type { NextFunction, Request, RequestHandler, Response } from 'express';
import helmet from 'helmet';

/**
 * Security headers of every API response (ADR 0013). The API serves JSON only, so its policy
 * allows nothing; the web container sets the headers of the app itself.
 */
export const securityHeaders: RequestHandler = helmet({
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      defaultSrc: ["'none'"],
      baseUri: ["'none'"],
      formAction: ["'none'"],
      frameAncestors: ["'none'"],
    },
  },
  crossOriginOpenerPolicy: { policy: 'same-origin' },
  crossOriginResourcePolicy: { policy: 'same-origin' },
  referrerPolicy: { policy: 'no-referrer' },
  strictTransportSecurity: { maxAge: 31_536_000, includeSubDomains: true },
  xFrameOptions: { action: 'deny' },
});

/**
 * Default caching of API responses (ADR 0013): only the browser may keep them (`private`, never a
 * shared proxy) and must revalidate before every use (`no-cache`). Endpoints that hand out tokens
 * or exports override this with `no-store`, as does the health check (ADR 0015).
 */
export function privateNoCache(_request: Request, response: Response, next: NextFunction): void {
  response.setHeader('Cache-Control', 'private, no-cache');
  next();
}
