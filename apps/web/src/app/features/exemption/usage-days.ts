import { EXEMPTION_TIME_ZONE, calendarDateIn } from '@fintrack/shared';

/** The days a usage of a tax year can have, `YYYY-MM-DD`. */
export interface UsageDays {
  min: string;
  max: string;
}

/**
 * From 1 January of the tax year up to its end, or up to today in Germany while it runs; `null` for a
 * year that has not started, which can already have orders from October on. The last day is also the
 * day to start with: today, or 31 December, when banks credit the interest of a year.
 */
export function usageDays(taxYear: number, now: Date): UsageDays | null {
  const today = calendarDateIn(EXEMPTION_TIME_ZONE, now);
  const min = `${taxYear}-01-01`;
  if (today < min) return null;
  const end = `${taxYear}-12-31`;
  return { min, max: today < end ? today : end };
}
