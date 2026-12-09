import { describe, expect, it } from 'vitest';
import { isCrossSiteRequest, isCsrfExempt, isForeignRead, isSafeMethod } from './cross-site.js';

const APP_ORIGIN = 'https://fintrack.example.org';

describe('isSafeMethod', () => {
  // HEAD is answered by the GET handler without a body.
  it.each(['GET', 'HEAD'])('treats %s as safe', (method) => {
    expect(isSafeMethod(method)).toBe(true);
  });

  it.each(['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'get', 'TRACE'])(
    'treats %s as unsafe',
    (method) => {
      expect(isSafeMethod(method)).toBe(false);
    },
  );
});

describe('isCsrfExempt', () => {
  it.each([
    ['GET', '/api/auth/me'],
    ['HEAD', '/api/config'],
    ['GET', '/api/health'],
    ['POST', '/api/health'],
  ])('exempts %s %s', (method, path) => {
    expect(isCsrfExempt(method, path)).toBe(true);
  });

  it.each([
    ['POST', '/api/auth/login'],
    ['DELETE', '/api/auth/me'],
    ['OPTIONS', '/api/auth/login'],
    ['POST', '/api/health/'],
    ['POST', '/api/healthz'],
  ])('checks %s %s', (method, path) => {
    expect(isCsrfExempt(method, path)).toBe(false);
  });
});

describe('isCrossSiteRequest', () => {
  it.each([
    ['same-origin request of the web app', { origin: APP_ORIGIN, secFetchSite: 'same-origin' }],
    ['request with the matching Origin only', { origin: APP_ORIGIN }],
  ])('allows a %s', (_name, headers) => {
    expect(isCrossSiteRequest(headers, APP_ORIGIN)).toBe(false);
  });

  it.each([
    ['a request without Origin and Sec-Fetch-Site', {}],
    ['a request without Origin', { secFetchSite: 'same-origin' }],
    [
      'the app Origin with Sec-Fetch-Site same-site',
      { origin: APP_ORIGIN, secFetchSite: 'same-site' },
    ],
    ['the app Origin with Sec-Fetch-Site none', { origin: APP_ORIGIN, secFetchSite: 'none' }],
    ['Sec-Fetch-Site cross-site', { origin: APP_ORIGIN, secFetchSite: 'cross-site' }],
    ['Sec-Fetch-Site same-site', { secFetchSite: 'same-site' }],
    ['Sec-Fetch-Site none (typed or bookmarked)', { secFetchSite: 'none' }],
    ['an unknown Sec-Fetch-Site value', { secFetchSite: 'sideways' }],
    ['another Origin', { origin: 'https://evil.example' }],
    ['another scheme', { origin: 'http://fintrack.example.org' }],
    ['another port', { origin: 'https://fintrack.example.org:8443' }],
    ['an opaque Origin', { origin: 'null' }],
    ['an Origin with a different case', { origin: 'HTTPS://FINTRACK.EXAMPLE.ORG' }],
    ['several Origin values', { origin: [APP_ORIGIN, APP_ORIGIN] }],
  ])('rejects %s', (_name, headers) => {
    expect(isCrossSiteRequest(headers, APP_ORIGIN)).toBe(true);
  });
});

describe('isForeignRead', () => {
  it.each([
    [{}],
    [{ secFetchSite: 'same-origin' }],
    [{ origin: APP_ORIGIN, secFetchSite: 'same-origin' }],
    [{ origin: APP_ORIGIN }],
  ])('lets a same-origin read %j pass, with or without headers', (headers) => {
    expect(isForeignRead(headers, APP_ORIGIN)).toBe(false);
  });

  it.each([
    [{ secFetchSite: 'cross-site' }],
    [{ secFetchSite: 'same-site' }],
    [{ secFetchSite: 'none' }],
    [{ origin: 'https://evil.example' }],
    [{ origin: 'null' }],
    [{ origin: APP_ORIGIN, secFetchSite: 'cross-site' }],
  ])('recognises the read %j as coming from another site', (headers) => {
    expect(isForeignRead(headers, APP_ORIGIN)).toBe(true);
  });
});
