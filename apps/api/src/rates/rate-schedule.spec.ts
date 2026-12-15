import { describe, expect, it } from 'vitest';
import { type ScheduledRate, endsByRule, nextRateDate } from './rate-schedule.js';

const rate = (values: Partial<ScheduledRate> = {}): ScheduledRate => ({
  startDate: '2026-12-15',
  rhythm: { type: 'monthly' },
  endRule: { type: 'never' },
  executedCount: 0,
  lastRunOn: null,
  status: 'active',
  ...values,
});

describe('nextRateDate', () => {
  it('starts with the start date', () => {
    expect(nextRateDate(rate())).toBe('2026-12-15');
  });

  it('counts every date from the start date, a month end stays one', () => {
    const monthEnd = rate({ startDate: '2027-01-31' });
    expect(nextRateDate({ ...monthEnd, lastRunOn: '2027-01-31' })).toBe('2027-02-28');
    expect(nextRateDate({ ...monthEnd, lastRunOn: '2027-02-28' })).toBe('2027-03-31');
  });

  it.each<[ScheduledRate['rhythm'], string]>([
    [{ type: 'weekly' }, '2026-12-22'],
    [{ type: 'quarterly' }, '2027-03-15'],
    [{ type: 'halfyearly' }, '2027-06-15'],
    [{ type: 'yearly' }, '2027-12-15'],
    [{ type: 'custom', every: 10, unit: 'day' }, '2026-12-25'],
    [{ type: 'custom', every: 2, unit: 'week' }, '2026-12-29'],
    [{ type: 'custom', every: 2, unit: 'month' }, '2027-02-15'],
    [{ type: 'custom', every: 3, unit: 'year' }, '2029-12-15'],
  ])('follows the rhythm %j', (rhythm, next) => {
    expect(nextRateDate(rate({ rhythm, lastRunOn: '2026-12-15' }))).toBe(next);
  });

  it('skips the dates up to the last run, also when it was not a date of the series', () => {
    expect(nextRateDate(rate({ lastRunOn: '2027-03-20' }))).toBe('2027-04-15');
  });

  it('follows a new start date or rhythm after the last run, never before it', () => {
    expect(nextRateDate(rate({ startDate: '2027-01-02', lastRunOn: '2026-12-15' }))).toBe(
      '2027-01-02',
    );
    const weekly = rate({ rhythm: { type: 'weekly' }, lastRunOn: '2027-01-15' });
    expect(nextRateDate(weekly)).toBe('2027-01-19');
    // Today's date was booked under the old start date already.
    expect(nextRateDate(rate({ startDate: '2027-01-15', lastRunOn: '2027-01-15' }))).toBe(
      '2027-02-15',
    );
  });

  it('has no date once the rate ended', () => {
    expect(nextRateDate(rate({ status: 'ended' }))).toBeNull();
  });

  it('has no date after the end date, but the end date itself', () => {
    const until = rate({ endRule: { type: 'date', date: '2027-02-15' } });
    expect(nextRateDate({ ...until, lastRunOn: '2027-01-15' })).toBe('2027-02-15');
    expect(nextRateDate({ ...until, lastRunOn: '2027-02-15' })).toBeNull();
    expect(nextRateDate(rate({ endRule: { type: 'date', date: '2026-12-14' } }))).toBeNull();
  });

  it('has no date once the number of deposits is reached', () => {
    const three = rate({ endRule: { type: 'count', count: 3 }, lastRunOn: '2027-01-15' });
    expect(nextRateDate({ ...three, executedCount: 2 })).toBe('2027-02-15');
    expect(nextRateDate({ ...three, executedCount: 3 })).toBeNull();
  });

  it('has no date after the last day of the calendar', () => {
    expect(nextRateDate(rate({ startDate: '2199-12-15', lastRunOn: '2199-12-15' }))).toBeNull();
  });

  it('ignores the goal: whether it is reached is known only to the database', () => {
    expect(nextRateDate(rate({ endRule: { type: 'goal' } }))).toBe('2026-12-15');
  });
});

describe('endsByRule', () => {
  it('never ends a rate without an end, or one that ends with its goal', () => {
    expect(endsByRule(rate({ lastRunOn: '2199-12-15' }), '2199-12-31')).toBe(false);
    expect(endsByRule(rate({ endRule: { type: 'goal' } }), '2199-12-31')).toBe(false);
  });

  it('ends once today has passed the end date', () => {
    const until = rate({ endRule: { type: 'date', date: '2027-02-15' } });
    expect(endsByRule(until, '2027-02-15')).toBe(false);
    expect(endsByRule(until, '2027-02-16')).toBe(true);
  });

  it('ends once the number of deposits is reached', () => {
    const three = rate({ endRule: { type: 'count', count: 3 } });
    expect(endsByRule({ ...three, executedCount: 2 }, '2026-12-15')).toBe(false);
    expect(endsByRule({ ...three, executedCount: 3 }, '2026-12-15')).toBe(true);
  });

  it('does not end a rate twice', () => {
    expect(
      endsByRule(
        rate({ status: 'ended', endRule: { type: 'count', count: 1 }, executedCount: 1 }),
        '2027-01-01',
      ),
    ).toBe(false);
  });
});
