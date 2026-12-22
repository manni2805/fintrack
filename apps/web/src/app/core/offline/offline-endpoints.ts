/**
 * The addresses whose answers the app keeps for reading without a connection (ADR 0028): what the
 * pages show, and nothing else. `*` stands for one id. A new endpoint is not kept until it is added
 * here; `offline-endpoints.spec.ts` asks for a decision about every `GET` of the API.
 *
 * `GET /api/auth/me` and `GET /api/config` are kept as well, but apart from these, with the owner of
 * the data (`OfflineCache.claim()`).
 */
export const KEPT_ENDPOINTS: readonly string[] = [
  '/api/households',
  '/api/households/*',
  '/api/households/*/members',
  '/api/households/*/overview',
  '/api/households/*/accounts',
  '/api/households/*/goals',
  '/api/households/*/rates',
  '/api/households/*/banks',
  '/api/households/*/bookings',
  '/api/households/*/bookings/years',
  '/api/households/*/persons',
  '/api/households/*/exemption-years',
  '/api/me/preferences',
  '/api/accounts/*',
  '/api/accounts/*/goals',
  '/api/goals/*',
  '/api/goals/*/cycles',
  '/api/goals/*/rates',
  '/api/bookings/*',
  '/api/notifications',
  '/api/exemption-allowances',
  '/api/exemption-orders/*',
  '/api/exemption-years/*',
  '/api/exemption-years/*/usages',
];

/** Every id of the API is a UUID, so a word such as `export` is never taken for one. */
const ID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const KEPT = new RegExp(`^(?:${KEPT_ENDPOINTS.join('|').replaceAll('*', ID)})$`, 'i');

export const isKeptEndpoint = (path: string): boolean => KEPT.test(path);

/** The whole address with its parameters in a fixed order: the same question has one entry. */
export function keyOf(urlWithParams: string): string {
  const [path = '', query = ''] = urlWithParams.split('?');
  const params = new URLSearchParams(query);
  params.sort();
  const sorted = params.toString();
  return sorted ? `${path}?${sorted}` : path;
}
