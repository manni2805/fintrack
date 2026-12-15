import { calendarDateIn } from '@fintrack/shared';

/** The day on the calendar of the device (`YYYY-MM-DD`) at `now`, or some days before it. */
export function deviceDay(now: Date, daysAgo = 0): string {
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo);
  return calendarDateIn(timeZone, day);
}
