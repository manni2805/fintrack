import { describe, expect, it } from 'vitest';
import {
  CLIENT_IP,
  PROXY_CASES,
  TRUSTED_PROXIES_CASES,
  nodeImageOf,
  verifyCase,
  verifyHeaders,
} from './check-web-proxy.mjs';

describe('nodeImageOf', () => {
  it('returns the pinned node image of a Dockerfile', () => {
    const dockerfile = [
      '# syntax',
      'FROM node:26.13.1-alpine3.24@sha256:' + 'a'.repeat(64) + ' AS build',
      'FROM nginx:1@sha256:' + 'b'.repeat(64),
    ].join('\n');
    expect(nodeImageOf(dockerfile)).toBe('node:26.13.1-alpine3.24@sha256:' + 'a'.repeat(64));
  });

  it('fails without a node image', () => {
    expect(() => nodeImageOf('FROM nginx:1\n')).toThrow('no node image');
  });
});

describe('PROXY_CASES', () => {
  it('covers a forged header from an untrusted peer and a trusted reverse proxy', () => {
    expect(PROXY_CASES.map((c) => c.trustedProxies)).toEqual(['', `${CLIENT_IP}/32`]);
    for (const c of PROXY_CASES) expect(c.forwardedFor).toContain('198.51.100.66');
  });

  it('never expects the forged leftmost address', () => {
    for (const c of PROXY_CASES) expect(c.expected).not.toBe('198.51.100.66');
  });
});

describe('verifyCase', () => {
  const [untrusted] = PROXY_CASES;

  it('accepts clean headers with the expected address', () => {
    expect(
      verifyCase(untrusted, { xForwardedFor: CLIENT_IP, xRealIp: CLIENT_IP, forwarded: null }),
    ).toEqual([]);
  });

  it('reports a forwarded client value', () => {
    expect(
      verifyCase(untrusted, {
        xForwardedFor: `198.51.100.66, ${CLIENT_IP}`,
        xRealIp: CLIENT_IP,
        forwarded: 'for=198.51.100.66',
      }),
    ).toEqual([
      `${untrusted.name}: X-Forwarded-For is '198.51.100.66, ${CLIENT_IP}', expected '${CLIENT_IP}'`,
      `${untrusted.name}: Forwarded must not reach the API`,
    ]);
  });
});

describe('verifyHeaders', () => {
  const appHeaders = {
    'content-security-policy':
      "default-src 'self'; script-src 'self' 'sha256-x='; style-src 'self'",
    'strict-transport-security': 'max-age=31536000; includeSubDomains',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'no-referrer',
    'permissions-policy': 'camera=()',
    'cross-origin-opener-policy': 'same-origin',
    'cross-origin-resource-policy': 'same-origin',
  };
  const apiHeaders = {
    'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
    'strict-transport-security': 'max-age=31536000; includeSubDomains',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'no-referrer',
    'cross-origin-opener-policy': 'same-origin',
    'cross-origin-resource-policy': 'same-origin',
    'cache-control': 'no-store',
  };
  const problem = (status, code) => ({
    status,
    headers: { ...apiHeaders, 'content-type': 'application/problem+json' },
    body: JSON.stringify({ type: 'about:blank', status, code, params: {} }),
  });
  const served = (type) => ({
    status: 200,
    headers: { ...appHeaders, 'cache-control': 'no-cache', 'content-type': type },
    body: '',
  });
  const good = () => ({
    '/': { status: 200, headers: { ...appHeaders, 'cache-control': 'no-cache' }, body: '<html>' },
    '/goals/42': {
      status: 200,
      headers: { ...appHeaders, 'cache-control': 'no-cache' },
      body: '<html>',
    },
    '/main-ABCDEFGH.js': {
      status: 404,
      headers: { ...appHeaders, 'cache-control': 'no-store' },
      body: '404',
    },
    '/ngsw.json': {
      status: 200,
      headers: { ...appHeaders, 'cache-control': 'no-cache' },
      body: '{}',
    },
    '/ngsw-worker.js': served('application/javascript'),
    '/index.html': served('text/html'),
    '/manifest.webmanifest': served('application/manifest+json'),
    '/icons/icon-512.png': served('image/png'),
    '/icons/icon.svg': served('image/svg+xml'),
    '/healthz': {
      status: 200,
      headers: { ...appHeaders, 'cache-control': 'no-store' },
      body: 'ok',
    },
    '/api': problem(404, 'NOT_FOUND'),
    '/api/echo': { status: 200, headers: { 'content-type': 'application/json' }, body: '{}' },
    'api down': problem(502, 'INTERNAL_ERROR'),
    'api restarted': { status: 200, headers: {}, body: '{}' },
  });

  it('accepts the headers of the web container', () => {
    expect(verifyHeaders(good())).toEqual([]);
  });

  it('reports a missing security header on an app response', () => {
    const responses = good();
    delete responses['/goals/42'].headers['strict-transport-security'];
    expect(verifyHeaders(responses)).toEqual(['/goals/42: strict-transport-security missing']);
  });

  it('reports a CSP that allows inline styles', () => {
    const responses = good();
    responses['/'].headers['content-security-policy'] += " 'unsafe-inline'";
    expect(verifyHeaders(responses)).toContain("/: content-security-policy allows 'unsafe-inline'");
  });

  it('reports a cacheable ngsw.json', () => {
    const responses = good();
    responses['/ngsw.json'].headers['cache-control'] = 'public, max-age=3600';
    expect(verifyHeaders(responses)).toEqual([
      "/ngsw.json: cache-control is 'public, max-age=3600', expected 'no-cache'",
    ]);
  });

  it.each([
    ['/manifest.webmanifest', 'application/manifest+json'],
    ['/icons/icon-512.png', 'image/png'],
  ])('reports %s that is not %s or that a browser may keep without asking', (name, type) => {
    const responses = good();
    responses[name].headers['content-type'] = 'text/html';
    responses[name].headers['cache-control'] = 'public, max-age=86400';
    expect(verifyHeaders(responses)).toEqual([
      `${name}: cache-control is 'public, max-age=86400', expected 'no-cache'`,
      `${name}: content-type is text/html, expected ${type}`,
    ]);
  });

  it('reports headers nginx added to a proxied API response', () => {
    const responses = good();
    responses['/api/echo'].headers['content-security-policy'] = "default-src 'self'";
    expect(verifyHeaders(responses)).toEqual([
      '/api/echo: nginx added content-security-policy to an API response',
    ]);
  });

  it('reports an API error of nginx that is not problem+json', () => {
    const responses = good();
    responses['api down'] = {
      status: 502,
      headers: { 'content-type': 'text/html' },
      body: '<html>',
    };
    expect(verifyHeaders(responses)).toContain(
      'api down: content-type is text/html, expected application/problem+json',
    );
  });
});

describe('TRUSTED_PROXIES_CASES', () => {
  it('rejects everything that would trust the whole internet or a huge range', () => {
    const rejected = TRUSTED_PROXIES_CASES.filter((c) => !c.valid).map((c) => c.value);
    expect(rejected).toEqual(
      expect.arrayContaining([
        '0.0.0.0/0',
        '::/0',
        '10.0.0.0/7',
        'fd00::/15',
        '300.1.1.1',
        'evil;x',
      ]),
    );
  });

  it('accepts single addresses and ranges from /8 and /16 on', () => {
    const accepted = TRUSTED_PROXIES_CASES.filter((c) => c.valid).map((c) => c.value);
    expect(accepted).toEqual(
      expect.arrayContaining([
        '10.91.80.1',
        '10.0.0.0/8',
        'fd00::/16',
        '10.91.80.1, 192.168.1.10/32',
      ]),
    );
  });
});
