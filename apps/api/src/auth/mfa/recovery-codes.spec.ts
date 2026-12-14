import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { newRecoveryCodes, recoveryCodeHash } from './recovery-codes.js';

const CODE = '0123-4567-89AB-CDEF';
const CANONICAL_HASH = createHash('sha256').update('0123456789ABCDEF').digest();

describe('recovery codes (ADR 0024)', () => {
  it('come as 10 different codes of 16 characters in four groups', () => {
    const codes = newRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) expect(code).toMatch(/^([0-9A-Z]{4}-){3}[0-9A-Z]{4}$/);
  });

  it('use all 32 characters of Crockford’s alphabet and no other: no I, L, O and U', () => {
    const used = new Set(Array.from({ length: 100 }, newRecoveryCodes).flat().join(''));
    expect([...used].sort().join('')).toBe('-0123456789ABCDEFGHJKMNPQRSTVWXYZ');
  });

  it('are stored as SHA-256 of the canonical form: upper case, without separators', () => {
    expect(recoveryCodeHash(CODE)).toEqual(CANONICAL_HASH);
  });

  it.each([
    '0123-4567-89ab-cdef',
    '0123456789ABCDEF',
    ' 0123 4567 89ab cdef ',
    '0123–4567—89AB-CDEF',
    'O123-4567-89AB-CDEF',
    'o123-4567-89AB-CDEF',
    '0I23-4567-89AB-CDEF',
    '0i23-4567-89AB-CDEF',
    '0L23-4567-89AB-CDEF',
    '0l23-4567-89AB-CDEF',
    'ol23 4567 89ab cdef',
  ])('are recognised in the spelling %j', (typed) => {
    expect(recoveryCodeHash(typed)).toEqual(CANONICAL_HASH);
  });

  it.each([
    '',
    '----',
    '0123-4567-89AB',
    '0123-4567-89AB-CDEF-G',
    'U123-4567-89AB-CDEF',
    'u123-4567-89AB-CDEF',
    '0123-4567-89AB-CDE*',
    '0123-4567-89AB-CDEÄ',
  ])('refuse text of another form: %j', (typed) => {
    expect(recoveryCodeHash(typed)).toBeNull();
  });

  it.each(['123456', '123 456', '012345', '000000'])(
    'never take the six digits of an authenticator app for a recovery code: %j',
    (typed) => {
      expect(recoveryCodeHash(typed)).toBeNull();
    },
  );
});
