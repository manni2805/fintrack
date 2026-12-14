import { MAX_CALENDAR_DATE } from './calendar-date.js';
import type { RepeatRule, RepeatUnit } from './repeat-rule.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** A rhythm is a number of days or a number of months; weeks and years are multiples of them. */
type Step = { days: number } | { months: number };

const custom = (every: number, unit: RepeatUnit): Step => {
  switch (unit) {
    case 'day':
      return { days: every };
    case 'week':
      return { days: 7 * every };
    case 'month':
      return { months: every };
    case 'year':
      return { months: 12 * every };
  }
};

function stepOf(rule: RepeatRule): Step | null {
  switch (rule.type) {
    case 'none':
      return null;
    case 'weekly':
      return { days: 7 };
    case 'monthly':
      return { months: 1 };
    case 'quarterly':
      return { months: 3 };
    case 'halfyearly':
      return { months: 6 };
    case 'yearly':
      return { months: 12 };
    case 'custom':
      return custom(rule.every, rule.unit);
  }
}

const partsOf = (date: string) => date.split('-').map(Number) as [number, number, number];

/** The day as a number: days since 1970-01-01. UTC has no change of the clock, so each has 24 hours. */
const dayNumber = (date: string): number => {
  const [year, month, day] = partsOf(date);
  return Date.UTC(year, month - 1, day) / DAY_MS;
};
const dateOfDay = (day: number): string => new Date(day * DAY_MS).toISOString().slice(0, 10);

/** The month as a number: months since the year 0. */
const monthNumber = (date: string): number => {
  const [year, month] = partsOf(date);
  return 12 * year + month - 1;
};
/** The given day of a month, or the last day of the month if it is shorter. */
const dateInMonth = (month: number, day: number): string => {
  const [year, index] = [Math.floor(month / 12), month % 12];
  // The day before the first one of the next month.
  const lastDay = new Date(Date.UTC(year, index + 1, 0)).getUTCDate();
  return dateOfDay(Date.UTC(year, index, Math.min(day, lastDay)) / DAY_MS);
};

/**
 * The first date of a series that is after the day `after`, or null if there is none up to
 * `MAX_CALENDAR_DATE` or the rule is `none`. All dates are `YYYY-MM-DD` as `isCalendarDate()` accepts
 * them.
 *
 * The series is `anchor` + k × rhythm for k = 0, 1, 2, … Every date is counted from the anchor and
 * not from the one before: 31 January monthly gives 28 February and then 31 March. A day that a month
 * does not have becomes its last day, so 29 February yearly gives 28 February, and 29 February again
 * in a leap year.
 */
export function nextRepeatDate(anchor: string, rule: RepeatRule, after: string): string | null {
  const step = stepOf(rule);
  if (step === null) return null;
  if (after < anchor) return anchor;

  let next: string;
  if ('days' in step) {
    const start = dayNumber(anchor);
    const passed = Math.floor((dayNumber(after) - start) / step.days);
    next = dateOfDay(start + (passed + 1) * step.days);
  } else {
    const [, , day] = partsOf(anchor);
    const start = monthNumber(anchor);
    const passed = Math.floor((monthNumber(after) - start) / step.months);
    const date = (k: number) => dateInMonth(start + k * step.months, day);
    // The date of the month of `after`, if the series has one there, can still be ahead.
    next = date(passed) > after ? date(passed) : date(passed + 1);
  }
  return next > MAX_CALENDAR_DATE ? null : next;
}
