import { describe, expect, it } from 'vitest';
import { ACCOUNTS_PER_HOUSEHOLD, MAX_BALANCE_CENTS, MIN_BALANCE_CENTS } from './accounts.js';
import { MAX_BOOKING_CENTS, MAX_SAVED_CENTS } from './bookings.js';
import { GOALS_PER_HOUSEHOLD } from './goals.js';

/** The sums of the overview are exact integers as long as these limits hold. */
describe('the key figures of a household at its limits', () => {
  it.each([
    ['total balance', ACCOUNTS_PER_HOUSEHOLD * MAX_BALANCE_CENTS],
    ['total balance, all accounts overdrawn', ACCOUNTS_PER_HOUSEHOLD * MIN_BALANCE_CENTS],
    ['saved amount', GOALS_PER_HOUSEHOLD * MAX_SAVED_CENTS],
  ])('keeps the %s a safe integer', (_figure, cents) => {
    expect(Number.isSafeInteger(cents)).toBe(true);
  });

  // The number of deposits has no limit, so this is the only bound of "Paid in".
  it('keeps "Paid in" a safe integer up to 90,071 deposits of the highest amount a month', () => {
    expect(Number.isSafeInteger(90_071 * MAX_BOOKING_CENTS)).toBe(true);
    expect(Number.isSafeInteger(90_072 * MAX_BOOKING_CENTS)).toBe(false);
  });
});
