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
 * True if a state-changing request did not come from the web app itself (ADR 0012): browsers send
 * `Sec-Fetch-Site` and `Origin` with every such request, so either one that does not name the
 * app's own origin is rejected. A request without both headers is no browser request and carries no
 * ambient cookies; the synchronizer token of the sessions slice covers it.
 */
export function isCrossSiteRequest(headers: FetchHeaders, appOrigin: string): boolean {
  const { origin, secFetchSite } = headers;
  if (secFetchSite !== undefined && secFetchSite !== 'same-origin') return true;
  if (origin !== undefined && origin !== appOrigin) return true;
  return false;
}
