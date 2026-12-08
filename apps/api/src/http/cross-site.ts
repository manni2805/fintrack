/**
 * Safe methods have no side effects and are never checked (rule: GET changes nothing; the one
 * deliberate exception, `GET /api/auth/csrf`, creates only an anonymous pre-session). HEAD is
 * answered by the GET handler without a body. Every other method, OPTIONS included, is checked.
 */
const SAFE_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD']);

export function isSafeMethod(method: string): boolean {
  return SAFE_METHODS.has(method);
}

/**
 * Paths that are never checked, whatever the method: the health check, which must work without a
 * session and never touch the database (ADR 0015). It has only a GET handler.
 */
const CSRF_EXEMPT_PATHS: ReadonlySet<string> = new Set(['/api/health']);

/** The complete list of exemptions from the CSRF protection (ADR 0012): GET and the health check. */
export function isCsrfExempt(method: string, path: string): boolean {
  return isSafeMethod(method) || CSRF_EXEMPT_PATHS.has(path);
}

export interface FetchHeaders {
  origin?: string | string[];
  secFetchSite?: string | string[];
}

/**
 * True if a state-changing request is not proven to come from the web app itself (ADR 0012): it
 * must carry an `Origin` equal to the origin of `APP_URL` (browsers send it with every such
 * request), and a `Sec-Fetch-Site`, if present, must be `same-origin`. A request without
 * `Origin` is rejected as well; the web app is the API's only client.
 */
export function isCrossSiteRequest(headers: FetchHeaders, appOrigin: string): boolean {
  const { origin, secFetchSite } = headers;
  if (secFetchSite !== undefined && secFetchSite !== 'same-origin') return true;
  return origin !== appOrigin;
}
