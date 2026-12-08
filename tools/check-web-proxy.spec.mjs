import { describe, expect, it } from 'vitest';
import { CLIENT_IP, PROXY_CASES, nodeImageOf, verifyCase } from './check-web-proxy.mjs';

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
