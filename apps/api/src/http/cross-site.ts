const SAFE_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Safe methods have no side effects and are never checked (rule: GET changes nothing). */
export function isSafeMethod(method: string): boolean {
  return SAFE_METHODS.has(method);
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
