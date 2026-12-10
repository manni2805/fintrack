import { describe, expect, it } from 'vitest';
import { normalizeEmail } from './email.js';

describe('normalizeEmail (ADR 0010)', () => {
  it('trims white space', () => {
    expect(normalizeEmail('  erika@example.org \n')).toBe('erika@example.org');
  });

  it('normalises to Unicode NFC', () => {
    expect(normalizeEmail('josé@example.org')).toBe('josé@example.org');
  });

  it('keeps the case; the database compares without regard to case (citext)', () => {
    expect(normalizeEmail('Erika@Example.ORG')).toBe('Erika@Example.ORG');
  });

  it('passes anything that is not a string on to the validation', () => {
    expect(normalizeEmail(42)).toBe(42);
  });
});
