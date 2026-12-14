import { describe, expect, it } from 'vitest';
import { centsTransformer } from './cents.transformer.js';

describe('centsTransformer', () => {
  it.each([
    ['0', 0],
    ['-1', -1],
    ['99999999999', 99_999_999_999],
    ['9007199254740991', Number.MAX_SAFE_INTEGER],
    ['-9007199254740991', Number.MIN_SAFE_INTEGER],
  ])('reads the bigint %s as a number', (stored, cents) => {
    expect(centsTransformer.from(stored)).toBe(cents);
  });

  it.each(['9007199254740992', '-9007199254740992', '1.5', '', 'abc'])(
    'refuses to read %j, which is not a safe integer',
    (stored) => {
      expect(() => centsTransformer.from(stored)).toThrow('not a safe integer');
    },
  );

  it.each([0, -1, 84_500, Number.MAX_SAFE_INTEGER])('writes %s unchanged', (cents) => {
    expect(centsTransformer.to(cents)).toBe(cents);
  });

  it.each([0.1, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1])(
    'refuses to write %s',
    (cents) => {
      expect(() => centsTransformer.to(cents)).toThrow('not a safe integer');
    },
  );

  it('keeps the amount out of the error message', () => {
    expect(() => centsTransformer.to(1234.5)).toThrow(/^(?!.*1234).*$/);
  });

  it('passes null and undefined through: an empty column, a field that is not written', () => {
    expect(centsTransformer.from(null)).toBeNull();
    expect(centsTransformer.to(null)).toBeNull();
    expect(centsTransformer.to(undefined)).toBeUndefined();
  });
});
