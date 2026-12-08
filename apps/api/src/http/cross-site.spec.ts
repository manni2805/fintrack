import { describe, expect, it } from 'vitest';
import { isCrossSiteRequest, isSafeMethod } from './cross-site.js';

const APP_ORIGIN = 'https://fintrack.example.org';

describe('isSafeMethod', () => {
  it.each(['GET', 'HEAD', 'OPTIONS'])('treats %s as safe', (method) => {
    expect(isSafeMethod(method)).toBe(true);
  });

  it.each(['POST', 'PUT', 'PATCH', 'DELETE', 'get', 'TRACE'])('treats %s as unsafe', (method) => {
    expect(isSafeMethod(method)).toBe(false);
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
