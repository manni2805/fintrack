import { afterEach, describe, expect, it } from 'vitest';
import {
  MAX_CALENDAR_DATE,
  MIN_CALENDAR_DATE,
  type RepeatRule,
  type RepeatUnit,
  isCalendarDate,
  nextRepeatDate,
} from './index.js';

const custom = (every: number, unit: RepeatUnit): RepeatRule => ({ type: 'custom', every, unit });

/** The next `count` dates, each one after the one before. */
function dates(anchor: string, rule: RepeatRule, count: number, after = anchor): string[] {
  const result: string[] = [];
  for (let last: string | null = after; result.length < count; result.push(last)) {
    last = nextRepeatDate(anchor, rule, last);
    if (last === null) break;
  }
  return result;
}

describe('nextRepeatDate', () => {
  it.each<[string, RepeatRule, string]>([
    ['weekly', { type: 'weekly' }, '2027-01-07'],
    ['monthly', { type: 'monthly' }, '2027-01-31'],
    ['quarterly', { type: 'quarterly' }, '2027-03-31'],
    ['halfyearly', { type: 'halfyearly' }, '2027-06-30'],
    ['yearly', { type: 'yearly' }, '2027-12-31'],
    ['every 10 days', custom(10, 'day'), '2027-01-10'],
    ['every 2 weeks', custom(2, 'week'), '2027-01-14'],
    ['every 2 months', custom(2, 'month'), '2027-02-28'],
    ['every 5 years', custom(5, 'year'), '2031-12-31'],
  ])('%s', (_, rule, expected) => {
    expect(nextRepeatDate('2026-12-31', rule, '2026-12-31')).toBe(expected);
  });

  it('has no next date without a rhythm', () => {
    expect(nextRepeatDate('2026-12-31', { type: 'none' }, '2026-12-31')).toBeNull();
    expect(nextRepeatDate('2026-12-31', { type: 'none' }, '2026-01-01')).toBeNull();
  });

  it('counts from the anchor, so a short month does not move the day for good', () => {
    expect(dates('2027-01-31', { type: 'monthly' }, 5)).toEqual([
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
      '2027-05-31',
      '2027-06-30',
    ]);
    expect(nextRepeatDate('2027-01-31', { type: 'monthly' }, '2028-01-31')).toBe('2028-02-29');
    expect(dates('2026-08-31', { type: 'quarterly' }, 3)).toEqual([
      '2026-11-30',
      '2027-02-28',
      '2027-05-31',
    ]);
  });

  it('comes back to 29 February in every leap year', () => {
    expect(dates('2024-02-29', { type: 'yearly' }, 5)).toEqual([
      '2025-02-28',
      '2026-02-28',
      '2027-02-28',
      '2028-02-29',
      '2029-02-28',
    ]);
    expect(nextRepeatDate('2096-02-29', { type: 'yearly' }, '2099-12-31')).toBe('2100-02-28');
    expect(nextRepeatDate('2096-02-29', { type: 'yearly' }, '2103-12-31')).toBe('2104-02-29');
  });

  it('skips the dates until the first one after the given day', () => {
    expect(nextRepeatDate('2020-01-31', { type: 'monthly' }, '2026-12-14')).toBe('2026-12-31');
    expect(nextRepeatDate('2020-01-31', { type: 'monthly' }, '2026-12-31')).toBe('2027-01-31');
    expect(nextRepeatDate('2020-01-31', { type: 'monthly' }, '2027-02-27')).toBe('2027-02-28');
    expect(nextRepeatDate('2020-01-31', { type: 'monthly' }, '2027-02-28')).toBe('2027-03-31');
    expect(nextRepeatDate('2026-12-14', { type: 'weekly' }, '2026-12-20')).toBe('2026-12-21');
    expect(nextRepeatDate('2026-12-14', { type: 'weekly' }, '2026-12-21')).toBe('2026-12-28');
    expect(nextRepeatDate('2020-05-05', custom(3, 'year'), '2026-05-04')).toBe('2026-05-05');
  });

  it('starts with the anchor itself if that is later', () => {
    for (const rule of [{ type: 'weekly' }, { type: 'monthly' }, custom(3, 'year')] as const) {
      expect(nextRepeatDate('2026-12-31', rule, '2026-12-30')).toBe('2026-12-31');
      expect(nextRepeatDate('2026-12-31', rule, MIN_CALENDAR_DATE)).toBe('2026-12-31');
    }
  });

  it('ends with the last allowed date', () => {
    expect(nextRepeatDate('2199-12-24', { type: 'weekly' }, '2199-12-24')).toBe(MAX_CALENDAR_DATE);
    expect(nextRepeatDate('2199-12-25', { type: 'weekly' }, '2199-12-25')).toBeNull();
    expect(nextRepeatDate('2199-11-30', { type: 'monthly' }, '2199-11-30')).toBe('2199-12-30');
    expect(nextRepeatDate('2199-12-01', { type: 'monthly' }, '2199-12-01')).toBeNull();
    expect(nextRepeatDate(MIN_CALENDAR_DATE, custom(999, 'year'), '2026-01-01')).toBeNull();
    for (const unit of ['day', 'week', 'month', 'year'] as const) {
      expect(nextRepeatDate(MAX_CALENDAR_DATE, custom(999, unit), MAX_CALENDAR_DATE)).toBeNull();
    }
  });

  it('finds the first date of the series after a day, whatever the rule', () => {
    // The series itself, calculated step by step without the function; daily dates for more than 1,500 days.
    const series = (anchor: string, unit: RepeatUnit, every: number): string[] => {
      const [year, month, day] = anchor.split('-').map(Number) as [number, number, number];
      return Array.from({ length: 1600 }, (_, k) => {
        if (unit === 'day' || unit === 'week') {
          const days = k * every * (unit === 'week' ? 7 : 1);
          return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
        }
        const months = month - 1 + k * every * (unit === 'year' ? 12 : 1);
        const lastDay = new Date(Date.UTC(year, months + 1, 0));
        lastDay.setUTCDate(Math.min(day, lastDay.getUTCDate()));
        return lastDay.toISOString().slice(0, 10);
      });
    };
    for (const anchor of ['2024-01-31', '2024-02-29', '2025-12-31', '2026-06-15']) {
      for (const unit of ['day', 'week', 'month', 'year'] as const) {
        for (const every of [1, 2, 7, 13]) {
          const all = series(anchor, unit, every);
          for (let offset = -40; offset < 1500; offset += 23) {
            const [year, month, day] = anchor.split('-').map(Number) as [number, number, number];
            const after = new Date(Date.UTC(year, month - 1, day + offset))
              .toISOString()
              .slice(0, 10);
            const next = nextRepeatDate(anchor, custom(every, unit), after);
            const expected = all.find((date) => date > after) ?? null;
            expect([anchor, unit, every, after, next]).toEqual([
              anchor,
              unit,
              every,
              after,
              expected !== null && isCalendarDate(expected) ? expected : null,
            ]);
          }
        }
      }
    }
  });

  describe('in other time zones', () => {
    const before = process.env['TZ'];
    afterEach(() => {
      if (before === undefined) delete process.env['TZ'];
      else process.env['TZ'] = before;
    });

    // Samoa had no 30 December 2011; New York and Berlin change the clock in between.
    it.each(['Pacific/Apia', 'Pacific/Kiritimati', 'America/New_York', 'Europe/Berlin'])(
      'is the same day in %s',
      (zone) => {
        process.env['TZ'] = zone;
        expect(nextRepeatDate('2011-12-23', { type: 'weekly' }, '2011-12-23')).toBe('2011-12-30');
        expect(nextRepeatDate('2011-12-29', custom(1, 'day'), '2011-12-29')).toBe('2011-12-30');
        expect(dates('2027-01-31', { type: 'monthly' }, 3)).toEqual([
          '2027-02-28',
          '2027-03-31',
          '2027-04-30',
        ]);
      },
    );
  });
});
