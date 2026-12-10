import { describe, expect, it } from 'vitest';
import {
  deriveCsrfToken,
  hashEquals,
  isWellFormedToken,
  newSessionToken,
  sha256,
} from './tokens.js';

describe('session tokens (ADR 0012)', () => {
  it('creates 256 random bits, base64url without padding', () => {
    const token = newSessionToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    expect(new Set(Array.from({ length: 100 }, newSessionToken)).size).toBe(100);
  });

  it('accepts only the shape of a session token', () => {
    expect(isWellFormedToken(newSessionToken())).toBe(true);
    for (const value of ['', 'abc', `${newSessionToken()}x`, 'a'.repeat(42) + '=', undefined]) {
      expect(isWellFormedToken(value)).toBe(false);
    }
  });

  it('stores tokens as SHA-256', () => {
    expect(sha256('abc').toString('hex')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(sha256('abc')).toHaveLength(32);
  });

  it('derives the CSRF token from the session token: stable, different per session', () => {
    const session = newSessionToken();
    const csrf = deriveCsrfToken(session);
    expect(csrf).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(deriveCsrfToken(session)).toBe(csrf);
    expect(deriveCsrfToken(newSessionToken())).not.toBe(csrf);
    expect(csrf).not.toBe(session);
  });

  it('compares hashes in constant time and rejects other lengths', () => {
    expect(hashEquals(sha256('a'), sha256('a'))).toBe(true);
    expect(hashEquals(sha256('a'), sha256('b'))).toBe(false);
    expect(hashEquals(sha256('a'), Buffer.alloc(16))).toBe(false);
  });
});
