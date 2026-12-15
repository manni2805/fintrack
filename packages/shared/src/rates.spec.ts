import { describe, expect, it } from 'vitest';
import {
  MAX_RATE_CENTS,
  MAX_RATE_END_COUNT,
  MIN_RATE_CENTS,
  RATES_PER_GOAL,
  RATES_TIME_ZONE,
  RATE_END_TYPES,
  RATE_RHYTHM_TYPES,
  RATE_STATUSES,
  calendarDateIn,
  rateToday,
} from './index.js';

describe('savings rates', () => {
  it('have the limits of the data model', () => {
    expect({
      RATES_PER_GOAL,
      MIN_RATE_CENTS,
      MAX_RATE_CENTS,
      MAX_RATE_END_COUNT,
      RATES_TIME_ZONE,
    }).toEqual({
      RATES_PER_GOAL: 10,
      MIN_RATE_CENTS: 1,
      MAX_RATE_CENTS: 99_999_999_999,
      MAX_RATE_END_COUNT: 999,
      RATES_TIME_ZONE: 'Europe/Berlin',
    });
  });

  it('store these values; none is renamed or removed', () => {
    expect(RATE_STATUSES).toEqual(['active', 'ended']);
    expect(RATE_END_TYPES).toEqual(['never', 'goal', 'date', 'count']);
  });

  it('repeat in every rhythm of a goal but never "none"', () => {
    expect(RATE_RHYTHM_TYPES).toEqual([
      'weekly',
      'monthly',
      'quarterly',
      'halfyearly',
      'yearly',
      'custom',
    ]);
  });
});

describe('calendarDateIn', () => {
  it.each([
    ['UTC', '2026-12-14T23:59:59.999Z', '2026-12-14'],
    ['Europe/Berlin', '2026-12-14T22:59:59.999Z', '2026-12-14'],
    ['Europe/Berlin', '2026-12-14T23:00:00.000Z', '2026-12-15'],
    ['Pacific/Apia', '2026-12-14T09:00:00.000Z', '2026-12-14'],
    ['Pacific/Apia', '2026-12-14T11:00:00.000Z', '2026-12-15'],
    ['America/Los_Angeles', '2026-12-15T07:59:00.000Z', '2026-12-14'],
  ])('gives the day of the calendar in %s at %s', (timeZone, instant, date) => {
    expect(calendarDateIn(timeZone, new Date(instant))).toBe(date);
  });

  it('does not depend on the time zone of the process', () => {
    const before = process.env['TZ'];
    try {
      process.env['TZ'] = 'Pacific/Apia';
      expect(calendarDateIn('UTC', new Date('2026-12-14T20:00:00Z'))).toBe('2026-12-14');
    } finally {
      if (before === undefined) delete process.env['TZ'];
      else process.env['TZ'] = before;
    }
  });
});

describe('rateToday', () => {
  it.each([
    // Winter: Berlin is UTC+1.
    ['2026-12-14T22:59:59Z', '2026-12-14'],
    ['2026-12-14T23:00:00Z', '2026-12-15'],
    // Summer: Berlin is UTC+2.
    ['2027-07-01T21:59:59Z', '2027-07-01'],
    ['2027-07-01T22:00:00Z', '2027-07-02'],
    // The nights the clocks change.
    ['2027-03-27T23:00:00Z', '2027-03-28'],
    ['2027-03-28T21:59:59Z', '2027-03-28'],
    ['2027-10-30T22:00:00Z', '2027-10-31'],
    ['2027-10-31T22:59:59Z', '2027-10-31'],
    ['2027-10-31T23:00:00Z', '2027-11-01'],
  ])('is the day in Berlin at %s', (instant, date) => {
    expect(rateToday(new Date(instant))).toBe(date);
  });
});
