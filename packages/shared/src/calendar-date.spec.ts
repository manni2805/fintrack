import { describe, expect, it } from 'vitest';
import { MAX_CALENDAR_DATE, MIN_CALENDAR_DATE, isCalendarDate } from './index.js';

describe('isCalendarDate', () => {
  it.each([MIN_CALENDAR_DATE, MAX_CALENDAR_DATE, '2026-12-31', '2028-02-29', '2000-02-29'])(
    'accepts %s',
    (date) => {
      expect(isCalendarDate(date)).toBe(true);
    },
  );

  it.each([
    ['a day before the first one', '1999-12-31'],
    ['a day after the last one', '2200-01-01'],
    ['a day the month does not have', '2026-02-30'],
    ['29 February of a year without it', '2026-02-29'],
    ['29 February 2100, which is no leap year', '2100-02-29'],
    ['a month that does not exist', '2026-13-01'],
    ['the day 0', '2026-12-00'],
    ['a timestamp', '2026-12-31T00:00:00Z'],
    ['a date without zeros', '2026-1-1'],
    ['a German date', '31.12.2026'],
    ['a week', '2026-W01'],
    ['spaces', ' 2026-12-31'],
    ['a line break at the end', '2026-12-31\n'],
    ['other digits', '٢٠٢٦-١٢-٣١'],
    ['nothing', ''],
    ['a number', 20261231],
    ['a Date', new Date('2026-12-31')],
    ['a list', ['2026-12-31']],
    ['null', null],
  ])('refuses %s', (_, value) => {
    expect(isCalendarDate(value)).toBe(false);
  });
});
