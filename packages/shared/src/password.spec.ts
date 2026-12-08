import { describe, expect, it } from 'vitest';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  normalizePassword,
  passwordLength,
  passwordLengthError,
} from './index.js';

describe('password length rules (ADR 0012)', () => {
  it('allows 12 to 128 characters', () => {
    expect([PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH]).toEqual([12, 128]);
  });

  it('normalises to Unicode NFC', () => {
    const decomposed = 'Café';
    expect(normalizePassword(decomposed)).toBe('Café');
  });

  it('counts code points, not UTF-16 units', () => {
    expect('🔑'.length).toBe(2);
    expect(passwordLength('🔑'.repeat(12))).toBe(12);
  });

  it('counts the NFC form, so a decomposed accent is one character', () => {
    expect(passwordLength('é'.repeat(12))).toBe(12);
  });

  it.each([
    ['', 'PASSWORD_TOO_SHORT'],
    ['a'.repeat(11), 'PASSWORD_TOO_SHORT'],
    ['🔑'.repeat(11), 'PASSWORD_TOO_SHORT'],
    ['a'.repeat(129), 'PASSWORD_TOO_LONG'],
    ['🔑'.repeat(129), 'PASSWORD_TOO_LONG'],
  ])('rejects %j with %s', (password, code) => {
    expect(passwordLengthError(password)?.code).toBe(code);
  });

  it('names the bound in the params', () => {
    expect(passwordLengthError('short')).toEqual({
      code: 'PASSWORD_TOO_SHORT',
      params: { min: 12 },
    });
    expect(passwordLengthError('x'.repeat(200))).toEqual({
      code: 'PASSWORD_TOO_LONG',
      params: { max: 128 },
    });
  });

  it.each(['a'.repeat(12), '🔑'.repeat(128), '            ', 'Ünïcödé pässwörd', 'a'.repeat(128)])(
    'accepts %j',
    (password) => {
      expect(passwordLengthError(password)).toBeNull();
    },
  );
});
