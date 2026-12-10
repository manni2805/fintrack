import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** 256 random bits, base64url without padding: 43 characters (ADR 0012). */
export function newSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * The token of an invitation or password reset link: 256 random bits like a session token, well
 * above the 128 bits ADR 0012 asks for. Stored only as its SHA-256.
 */
export function newLinkToken(): string {
  return randomBytes(32).toString('base64url');
}

/** The shape of every token FinTrack creates: 43 base64url characters. */
export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** True if `value` has the shape of a session or CSRF token; anything else is never looked up. */
export function isWellFormedToken(value: unknown): value is string {
  return typeof value === 'string' && TOKEN_PATTERN.test(value);
}

/** SHA-256 of a token: the only form in which tokens are stored. */
export function sha256(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

/** Domain separation: the HMAC key below is used for nothing else. */
const CSRF_CONTEXT = 'fintrack csrf token v1';

/**
 * The synchronizer token of a session, derived from the session token with HMAC-SHA-256 (ADR 0012).
 * It is as unpredictable as the session token itself and cannot be turned back into it. Deriving
 * it, instead of storing a second random value, lets `GET /api/auth/csrf` hand out the token of an
 * existing session again although the database holds only its hash – every tab of the web app gets
 * the same token, and it changes exactly when the session token changes.
 */
export function deriveCsrfToken(sessionToken: string): string {
  return createHmac('sha256', sessionToken).update(CSRF_CONTEXT).digest('base64url');
}

/** Constant-time comparison of two hashes; different lengths never match. */
export function hashEquals(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}
