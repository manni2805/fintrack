import type { CookieOptions } from 'express';
import { isWellFormedToken } from './tokens.js';

/**
 * The session cookie (ADR 0012). The `__Host-` prefix makes browsers accept it only with `Secure`,
 * `Path=/` and without `Domain`, so no subdomain can set or overwrite it.
 */
export const SESSION_COOKIE = '__Host-fintrack_session';

/** Attributes of the session cookie; it lives until the session's absolute expiry. */
export function sessionCookieOptions(expires: Date): CookieOptions {
  return { httpOnly: true, secure: true, sameSite: 'lax', path: '/', expires };
}

/**
 * The session token from a `Cookie` header, or `undefined` if there is none, it is malformed, or
 * the header carries the cookie twice (ambiguous, so neither is used).
 */
export function readSessionCookie(header: string | undefined): string | undefined {
  if (header === undefined) return undefined;
  const values = header
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.startsWith(`${SESSION_COOKIE}=`))
    .map((part) => part.slice(SESSION_COOKIE.length + 1));
  if (values.length !== 1) return undefined;
  return isWellFormedToken(values[0]) ? values[0] : undefined;
}
