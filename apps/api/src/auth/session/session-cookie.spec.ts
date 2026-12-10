import { describe, expect, it } from 'vitest';
import { SESSION_COOKIE, readSessionCookie, sessionCookieOptions } from './session-cookie.js';

const TOKEN = 'A'.repeat(43);

describe('session cookie (ADR 0012)', () => {
  it('is named with the __Host- prefix', () => {
    expect(SESSION_COOKIE).toBe('__Host-fintrack_session');
  });

  it('is HttpOnly, Secure, SameSite=Lax, Path=/ and has no Domain', () => {
    const expires = new Date('2026-12-08T12:00:00Z');
    expect(sessionCookieOptions(expires)).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/',
      expires,
    });
  });

  it.each([
    [`${SESSION_COOKIE}=${TOKEN}`, TOKEN],
    [`theme=dark; ${SESSION_COOKIE}=${TOKEN}; other=1`, TOKEN],
    [`${SESSION_COOKIE}=${TOKEN};other=1`, TOKEN],
  ])('reads the token from %j', (header, token) => {
    expect(readSessionCookie(header)).toBe(token);
  });

  it.each([
    ['no header', undefined],
    ['another cookie', 'fintrack_session=' + TOKEN],
    ['a cookie without the prefix', `x${SESSION_COOKIE}=${TOKEN}`],
    ['a malformed value', `${SESSION_COOKIE}=not-a-token`],
    ['an empty value', `${SESSION_COOKIE}=`],
    ['two session cookies', `${SESSION_COOKIE}=${TOKEN}; ${SESSION_COOKIE}=${'B'.repeat(43)}`],
  ])('ignores %s', (_name, header) => {
    expect(readSessionCookie(header)).toBeUndefined();
  });
});
