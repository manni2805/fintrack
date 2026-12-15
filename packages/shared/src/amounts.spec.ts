import { describe, expect, it } from 'vitest';
import {
  MAX_AMOUNT_CENTS,
  MAX_BALANCE_CENTS,
  MAX_BOOKING_CENTS,
  MAX_GOAL_TARGET_CENTS,
  MAX_RATE_CENTS,
  MAX_SAVED_CENTS,
  MIN_BALANCE_CENTS,
} from './index.js';

describe('MAX_AMOUNT_CENTS', () => {
  it('is €999,999,999.99, and sums of many amounts stay exact integers', () => {
    expect(MAX_AMOUNT_CENTS).toBe(99_999_999_999);
    expect(Number.isSafeInteger(MAX_AMOUNT_CENTS * 10_000)).toBe(true);
  });

  it('is the limit of every amount of the API', () => {
    expect({
      MAX_BALANCE_CENTS,
      MAX_BOOKING_CENTS,
      MAX_GOAL_TARGET_CENTS,
      MAX_RATE_CENTS,
      MAX_SAVED_CENTS,
    }).toEqual({
      MAX_BALANCE_CENTS: MAX_AMOUNT_CENTS,
      MAX_BOOKING_CENTS: MAX_AMOUNT_CENTS,
      MAX_GOAL_TARGET_CENTS: MAX_AMOUNT_CENTS,
      MAX_RATE_CENTS: MAX_AMOUNT_CENTS,
      MAX_SAVED_CENTS: MAX_AMOUNT_CENTS,
    });
    expect(MIN_BALANCE_CENTS).toBe(-MAX_AMOUNT_CENTS);
  });
});
