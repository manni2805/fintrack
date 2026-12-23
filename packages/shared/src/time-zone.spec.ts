import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TIME_ZONE,
  TIME_ZONE_MAX_LENGTH,
  isTimeZone,
  knownTimeZone,
  todayIn,
} from './index.js';

describe('isTimeZone', () => {
  it.each([
    'Europe/Berlin',
    'UTC',
    'America/Argentina/Buenos_Aires',
    'America/Port-au-Prince',
    'Etc/GMT+5',
    // Both names of one zone: browsers list one or the other.
    'Asia/Calcutta',
    'Asia/Kolkata',
  ])('takes %s', (name) => {
    expect(isTimeZone(name)).toBe(true);
  });

  it.each([
    ['an unknown name', 'Europe/Atlantis'],
    ['an empty text', ''],
    ['an offset', '+05:30'],
    ['a space', ' Europe/Berlin'],
    ['a line break', 'Europe/Berlin\n'],
    ['a text that is too long', `Europe/${'x'.repeat(TIME_ZONE_MAX_LENGTH)}`],
    ['null', null],
    ['a number', 1],
  ])('refuses %s', (_case, value) => {
    expect(isTimeZone(value)).toBe(false);
  });

  it('takes every name the runtime lists', () => {
    expect(Intl.supportedValuesOf('timeZone').filter((name) => !isTimeZone(name))).toEqual([]);
  });
});

describe('knownTimeZone', () => {
  it('keeps a known name and falls back to the default otherwise', () => {
    expect(DEFAULT_TIME_ZONE).toBe('Europe/Berlin');
    expect(knownTimeZone('Pacific/Apia')).toBe('Pacific/Apia');
    for (const name of ['Mars/Olympus_Mons', '', null, undefined]) {
      expect(knownTimeZone(name)).toBe(DEFAULT_TIME_ZONE);
    }
  });
});

describe('todayIn', () => {
  it.each([
    // Winter: Berlin is UTC+1. Summer: UTC+2.
    ['Europe/Berlin', '2026-12-14T22:59:59Z', '2026-12-14'],
    ['Europe/Berlin', '2026-12-14T23:00:00Z', '2026-12-15'],
    ['Europe/Berlin', '2027-07-01T21:59:59Z', '2027-07-01'],
    ['Europe/Berlin', '2027-07-01T22:00:00Z', '2027-07-02'],
    // The nights the clocks change.
    ['Europe/Berlin', '2027-03-27T23:00:00Z', '2027-03-28'],
    ['Europe/Berlin', '2027-03-28T21:59:59Z', '2027-03-28'],
    ['Europe/Berlin', '2027-10-30T22:00:00Z', '2027-10-31'],
    ['Europe/Berlin', '2027-10-31T22:59:59Z', '2027-10-31'],
    ['Europe/Berlin', '2027-10-31T23:00:00Z', '2027-11-01'],
    // One instant, three days.
    ['Pacific/Pago_Pago', '2026-12-15T10:30:00Z', '2026-12-14'],
    ['UTC', '2026-12-15T10:30:00Z', '2026-12-15'],
    ['Pacific/Kiritimati', '2026-12-15T10:30:00Z', '2026-12-16'],
    // An offset with a quarter of an hour.
    ['Asia/Kathmandu', '2026-12-14T18:14:59Z', '2026-12-14'],
    ['Asia/Kathmandu', '2026-12-14T18:15:00Z', '2026-12-15'],
    // A name this runtime does not know: the day in Berlin.
    ['Mars/Olympus_Mons', '2026-12-14T23:00:00Z', '2026-12-15'],
  ])('in %s at %s is %s', (timeZone, instant, date) => {
    expect(todayIn(timeZone, new Date(instant))).toBe(date);
  });
});
