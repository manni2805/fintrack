import { calendarDateIn } from './calendar-date.js';

/** The time zone of a new household, and the one every household had before it could choose. */
export const DEFAULT_TIME_ZONE = 'Europe/Berlin';

/** The longest name FinTrack stores; the longest one of the IANA database has 30 characters. */
export const TIME_ZONE_MAX_LENGTH = 64;

/** Field error code on `timeZone`: not the name of a time zone the server knows (ADR 0031). */
export const TIME_ZONE_UNKNOWN = 'TIME_ZONE_UNKNOWN';

/** `Region/City` and the few names without a region (`UTC`); not an offset such as `+01:00`. */
const NAME = /^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)*$/;

/**
 * Whether `value` is the name of a time zone (IANA) that this runtime can compute with. Older names
 * (`Asia/Calcutta`) count as well as newer ones (`Asia/Kolkata`): browsers list different ones.
 */
export function isTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > TIME_ZONE_MAX_LENGTH || !NAME.test(value)) {
    return false;
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/**
 * The time zone to compute with for a stored name: the name itself, or `DEFAULT_TIME_ZONE` when it
 * is missing (an answer stored by an older version) or this runtime does not know it. So a name
 * that one server or browser knows and another does not never stops anything (ADR 0031).
 */
export const knownTimeZone = (stored: string | null | undefined): string =>
  isTimeZone(stored) ? stored : DEFAULT_TIME_ZONE;

/** Today (`YYYY-MM-DD`) for a household with this time zone at `now` (ADR 0031). */
export const todayIn = (timeZone: string | null | undefined, now: Date): string =>
  calendarDateIn(knownTimeZone(timeZone), now);
