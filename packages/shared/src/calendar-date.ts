/** The first and the last day that a date of the user can have, e.g. the due date of a goal. */
export const MIN_CALENDAR_DATE = '2000-01-01';
export const MAX_CALENDAR_DATE = '2199-12-31';

/**
 * The day of the calendar (`YYYY-MM-DD`) at `instant` in an IANA time zone such as `Europe/Berlin`,
 * whatever the time zone of the process.
 */
export function calendarDateIn(timeZone: string, instant: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((candidate) => candidate.type === type)?.value ?? '';
  return `${part('year').padStart(4, '0')}-${part('month')}-${part('day')}`;
}

/**
 * True for a day of the calendar as `YYYY-MM-DD`, from `MIN_CALENDAR_DATE` to `MAX_CALENDAR_DATE`.
 * Such a date has no time and no time zone. Keep it a string; a `Date` can move it to another day.
 */
export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)) return false;
  if (value < MIN_CALENDAR_DATE || value > MAX_CALENDAR_DATE) return false;
  const [year, month, day] = value.split('-').map(Number) as [number, number, number];
  // A day that the month does not have becomes one of the next month.
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}
