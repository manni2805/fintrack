import { KEPT_ENDPOINTS, isKeptEndpoint, keyOf } from './offline-endpoints';

declare const process: {
  getBuiltinModule(id: 'node:fs'): { readFileSync(path: string, encoding: 'utf8'): string };
};

/** Every other `GET` of the API, and why the device does not keep its answer (ADR 0028). */
const LEFT_OUT: Readonly<Record<string, string>> = {
  '/api/health': 'for the operator, not for a page',
  '/api/auth/csrf': 'a token',
  '/api/auth/me': 'kept as the owner of the data, not as an answer (OfflineCache.claim)',
  '/api/config': 'kept with the owner of the data (OfflineCache.claim)',
  '/api/me/mfa': 'the state of the second factor',
  '/api/me/sessions': 'devices and times of the sessions',
  '/api/households/*/invitations': 'invitations, with e-mail addresses of people outside',
  '/api/households/*/bookings/export': 'an export; online only (ADR 0004)',
  '/api/households/*/exemption-holders': 'only the sheet B15 asks, to change something',
  '/api/households/*/exemption-banks': 'only the sheet B12 asks, to change something',
  '/api/households/*/bank-logos/*': 'an image; offline the initials are shown',
  '/api/exemption-holders/*/shares': 'the sheet B33 asks what is stored after a lost answer',
  '/api/exemption-usages/*': 'the sheet B14 asks what is stored after a lost answer',
  '/api/admin/audit-events':
    'who signed in and from which address, for everybody; online only (ADR 0030)',
  '/api/admin/invitations': 'notes and e-mail addresses of invited people; online only (ADR 0030)',
  '/api/admin/overview': 'numbers for the administrator; online only (ADR 0030)',
  '/api/admin/registration': 'settings of the administrator; online only (ADR 0030)',
  '/api/admin/status': 'how FinTrack is set up; online only (ADR 0030)',
  '/api/admin/users': 'names and e-mail addresses of everybody; online only (ADR 0030)',
  '/api/admin/users/*': 'names and e-mail addresses of everybody; online only (ADR 0030)',
};

const ID = '0190a1b2-c3d4-7e5f-8a6b-1c2d3e4f5a6b';

/** The `GET` routes of the API with `*` for each parameter. */
function getRoutes(): string[] {
  const file = '../../docs/reference/api/openapi.json';
  const text = process.getBuiltinModule('node:fs').readFileSync(file, 'utf8');
  const { paths } = JSON.parse(text) as { paths: Record<string, Record<string, unknown>> };
  return Object.entries(paths)
    .filter(([, methods]) => 'get' in methods)
    .map(([path]) => path.replaceAll(/\{[^}]+\}/g, '*'));
}

describe('the addresses kept for offline reading', () => {
  it('are decided for every GET of the API', () => {
    const decided = [...KEPT_ENDPOINTS, ...Object.keys(LEFT_OUT)];
    expect(getRoutes().filter((route) => !decided.includes(route))).toEqual([]);
  });

  it('exist in the API, and none is on both lists', () => {
    const decided = [...KEPT_ENDPOINTS, ...Object.keys(LEFT_OUT)];
    expect(decided.filter((route) => !getRoutes().includes(route))).toEqual([]);
    expect(new Set(decided).size).toBe(decided.length);
  });

  it.each(KEPT_ENDPOINTS)('keeps %s', (route) => {
    expect(isKeptEndpoint(route.replaceAll('*', ID))).toBe(true);
  });

  it.each(Object.keys(LEFT_OUT))('never keeps %s', (route) => {
    expect(isKeptEndpoint(route.replaceAll('*', ID))).toBe(false);
  });

  it('takes no other word for an id, and no longer address for a known one', () => {
    expect(isKeptEndpoint('/api/goals/export')).toBe(false);
    expect(isKeptEndpoint(`/api/goals/${ID}/secrets`)).toBe(false);
    expect(isKeptEndpoint(`/other/api/goals/${ID}`)).toBe(false);
  });

  it('knows the same question by its parameters in any order', () => {
    expect(keyOf('/api/x?year=2026&goalId=b&goalId=a')).toBe('/api/x?goalId=b&goalId=a&year=2026');
    expect(keyOf('/api/x?page=1')).not.toBe(keyOf('/api/x?page=2'));
    expect(keyOf('/api/x')).toBe('/api/x');
  });
});
