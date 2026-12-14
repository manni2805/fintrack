import { describe, expect, it } from 'vitest';
import { newRecoveryCodes, recoveryCodeHash } from './recovery-codes.js';

describe('recovery codes (ADR 0024)', () => {
  it('come as 10 different codes of 80 bits in four groups', () => {
    const codes = newRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) expect(code).toMatch(/^([A-Z2-7]{4}-){3}[A-Z2-7]{4}$/);
  });

  it('are stored as SHA-256 of the code without separators', () => {
    expect(recoveryCodeHash('ABCD-EFGH-IJKL-MNOP')?.toString('hex')).toBe(
      'e7e8b89c2721d290cc5f55425491ecd6831355e91063f20b39c22f9ec6a71f91',
    );
  });

  it.each([
    'abcd-efgh-ijkl-mnop',
    'ABCDEFGHIJKLMNOP',
    ' abcd efgh ijkl mnop ',
    'ABCD–EFGH—IJKL-MNOP',
  ])('ignore case, spaces and dashes: %j', (typed) => {
    expect(recoveryCodeHash(typed)).toEqual(recoveryCodeHash('ABCD-EFGH-IJKL-MNOP'));
  });

  it('read 0 as O and 1 as I: the codes contain neither, but people copy them from paper', () => {
    expect(recoveryCodeHash('ABCD-EFGH-1JKL-MN0P')).toEqual(
      recoveryCodeHash('ABCD-EFGH-IJKL-MNOP'),
    );
  });

  it.each(['', '123456', 'ABCD-EFGH-IJKL', 'ABCD-EFGH-IJKL-MNOP-Q', 'ABCD-EFGH-IJKL-MNO8', '----'])(
    'refuse text of another form: %j',
    (typed) => {
      expect(recoveryCodeHash(typed)).toBeNull();
    },
  );
});
