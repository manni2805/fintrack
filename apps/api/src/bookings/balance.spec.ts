import { MAX_SAVED_CENTS } from '@fintrack/shared';
import { describe, expect, it } from 'vitest';
import { type Entry, rebalance } from './balance.js';

const deposit = (amountCents: number): Entry => ({ type: 'in', amountCents });
const withdrawal = (amountCents: number): Entry => ({ type: 'out', amountCents });

describe('rebalance', () => {
  it.each<[string, number, Entry | null, Entry | null, number]>([
    ['a deposit', 500, null, deposit(200), 700],
    ['a withdrawal of a part', 500, null, withdrawal(200), 300],
    ['a withdrawal of everything', 500, null, withdrawal(500), 0],
    ['a deposit that goes', 500, deposit(200), null, 300],
    ['a withdrawal that goes', 300, withdrawal(200), null, 500],
    ['a lower deposit', 500, deposit(200), deposit(100), 400],
    ['a higher withdrawal', 300, withdrawal(200), withdrawal(300), 200],
    ['a deposit that becomes a withdrawal', 500, deposit(200), withdrawal(200), 100],
    ['a withdrawal that becomes a deposit', 300, withdrawal(200), deposit(200), 700],
    ['up to the largest amount', MAX_SAVED_CENTS - 1, null, deposit(1), MAX_SAVED_CENTS],
  ])('%s', (_, saved, removed, added, expected) => {
    expect(rebalance(saved, removed, added)).toEqual({ savedCents: expected });
  });

  it('refuses a withdrawal of more than is saved', () => {
    expect(rebalance(500, null, withdrawal(501))).toEqual({
      problem: { code: 'WITHDRAWAL_EXCEEDS_SAVED', maxCents: 500 },
    });
    // What is saved without the old version of the withdrawal.
    expect(rebalance(100, withdrawal(400), withdrawal(600))).toEqual({
      problem: { code: 'WITHDRAWAL_EXCEEDS_SAVED', maxCents: 500 },
    });
    expect(rebalance(0, null, withdrawal(1))).toEqual({
      problem: { code: 'WITHDRAWAL_EXCEEDS_SAVED', maxCents: 0 },
    });
  });

  it('refuses to take away a deposit that was withdrawn again, and says what has to stay', () => {
    // 1,000 deposited, 700 withdrawn: of a deposit of 800, 500 has to stay.
    const saved = 300;
    for (const added of [null, deposit(499), withdrawal(1), withdrawal(800)]) {
      expect(rebalance(saved, deposit(800), added)).toEqual({
        problem: { code: 'DEPOSIT_ALREADY_WITHDRAWN', minCents: 500 },
      });
    }
    expect(rebalance(saved, deposit(800), deposit(500))).toEqual({ savedCents: 0 });
  });

  it('refuses more than the largest amount', () => {
    expect(rebalance(MAX_SAVED_CENTS, null, deposit(1))).toEqual({
      problem: { code: 'SAVED_TOO_HIGH' },
    });
    expect(rebalance(MAX_SAVED_CENTS - 10, withdrawal(20), null)).toEqual({
      problem: { code: 'SAVED_TOO_HIGH' },
    });
    expect(rebalance(MAX_SAVED_CENTS - 10, withdrawal(20), withdrawal(10))).toEqual({
      savedCents: MAX_SAVED_CENTS,
    });
  });
});
