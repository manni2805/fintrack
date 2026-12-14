import { describe, expect, it } from 'vitest';
import { isBalanceCheckIgnored, needsBalanceCheck } from './index.js';

const NOW = new Date('2026-12-14T12:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
/** The time `days` days and `ms` milliseconds before now. */
const ago = (days: number, ms = 0) => new Date(NOW.getTime() - days * DAY - ms).toISOString();

describe('needsBalanceCheck (S06, S07)', () => {
  it.each([
    ['just set', ago(0), false],
    ['set exactly 30 days ago', ago(30), false],
    ['set 30 days and a millisecond ago', ago(30, 1), true],
    ['set a year ago', ago(365), true],
    ['set later than now: the clocks differ', ago(-1), false],
  ])('a balance %s', (_, balanceUpdatedAt, expected) => {
    expect(needsBalanceCheck({ balanceUpdatedAt, attentionIgnoredAt: null }, NOW)).toBe(expected);
  });

  it.each([
    ['just now', ago(0), false],
    ['exactly 30 days ago', ago(30), false],
    ['30 days and a millisecond ago', ago(30, 1), true],
    ['later than now: the clocks differ', ago(-1), false],
  ])('an old balance ignored %s', (_, attentionIgnoredAt, expected) => {
    expect(needsBalanceCheck({ balanceUpdatedAt: ago(90), attentionIgnoredAt }, NOW)).toBe(
      expected,
    );
  });

  it('counts 24-hour days, so the change to summer time moves nothing', () => {
    const now = new Date('2026-04-10T10:00:00.000Z');
    const balanceUpdatedAt = '2026-03-11T10:00:00.000Z';
    expect(needsBalanceCheck({ balanceUpdatedAt, attentionIgnoredAt: null }, now)).toBe(false);
    expect(
      needsBalanceCheck(
        { balanceUpdatedAt, attentionIgnoredAt: null },
        new Date(now.getTime() + 1),
      ),
    ).toBe(true);
  });
});

describe('isBalanceCheckIgnored', () => {
  it.each([
    [null, false],
    [ago(0), true],
    [ago(30), true],
    [ago(30, 1), false],
  ])('ignored at %s: %s', (attentionIgnoredAt, expected) => {
    expect(isBalanceCheckIgnored({ attentionIgnoredAt }, NOW)).toBe(expected);
  });
});
