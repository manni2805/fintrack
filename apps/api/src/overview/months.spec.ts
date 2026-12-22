import { describe, expect, it } from 'vitest';
import { addMonths, lastMonths } from './months.js';

describe('addMonths', () => {
  it.each([
    ['2026-12', 1, '2027-01'],
    ['2027-01', -1, '2026-12'],
    ['2026-06', 0, '2026-06'],
    ['2028-02', -24, '2026-02'],
    ['2026-11', 14, '2028-01'],
  ])('%s and %i months is %s', (month, count, result) => {
    expect(addMonths(month, count)).toBe(result);
  });
});

describe('lastMonths', () => {
  it('ends with the month itself and crosses the year', () => {
    expect(lastMonths('2027-02', 6)).toEqual([
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
      '2027-01',
      '2027-02',
    ]);
  });
});
