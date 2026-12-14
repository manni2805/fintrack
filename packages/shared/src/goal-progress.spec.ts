import { describe, expect, it } from 'vitest';
import { MAX_SAVED_CENTS, goalProgress } from './index.js';

describe('goalProgress', () => {
  it.each<[string, number, number, object]>([
    ['nothing saved', 0, 54_000, { reached: false, percent: 0, missingCents: 54_000 }],
    ['half', 27_000, 54_000, { reached: false, percent: 50, missingCents: 27_000 }],
    ['less than 1 %', 1, 54_000, { reached: false, percent: 0, missingCents: 53_999 }],
    ['one cent missing', 53_999, 54_000, { reached: false, percent: 99, missingCents: 1 }],
    ['exactly the target', 54_000, 54_000, { reached: true, percent: 100, missingCents: 0 }],
    ['more than the target', 60_000, 54_000, { reached: true, percent: 100, missingCents: 0 }],
    ['the smallest target', 1, 1, { reached: true, percent: 100, missingCents: 0 }],
    ['an amount below zero', -1, 100, { reached: false, percent: 0, missingCents: 101 }],
    ['no target', 0, 0, { reached: true, percent: 100, missingCents: 0 }],
  ])('%s', (_, savedCents, targetCents, expected) => {
    expect(goalProgress({ savedCents, targetCents })).toEqual(expected);
  });

  it('calculates in whole cents up to the largest amount', () => {
    const targetCents = MAX_SAVED_CENTS;
    expect(goalProgress({ savedCents: targetCents - 1, targetCents })).toEqual({
      reached: false,
      percent: 99,
      missingCents: 1,
    });
    // 0.29 × 100 is 28.999999999999996 in floating point.
    expect(goalProgress({ savedCents: 29, targetCents: 100 }).percent).toBe(29);
  });
});
