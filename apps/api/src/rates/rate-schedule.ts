import { nextRepeatDate } from '@fintrack/shared';
import type { Rate } from './rate.entity.js';

/** What the dates of a rate depend on. */
export type ScheduledRate = Pick<
  Rate,
  'startDate' | 'rhythm' | 'endRule' | 'executedCount' | 'lastRunOn' | 'status'
>;

/**
 * The next date of a rate (data model: derived values), or null once it ended or no date is left.
 *
 * The dates are `startDate` + k × rhythm, counted from the start date, and the next one is the first
 * after `lastRunOn`: a date that was booked or passed is never booked again, also after the start
 * date or the rhythm changed. The end rule leaves no date after its end date and none once the
 * number of deposits is reached. Whether the goal is reached is a question for the database.
 */
export function nextRateDate(rate: ScheduledRate): string | null {
  const { startDate, rhythm, endRule, lastRunOn } = rate;
  if (rate.status === 'ended') return null;
  if (endRule.type === 'count' && rate.executedCount >= endRule.count) return null;
  const next = lastRunOn === null ? startDate : nextRepeatDate(startDate, rhythm, lastRunOn);
  if (next === null) return null;
  return endRule.type === 'date' && next > endRule.date ? null : next;
}

/**
 * Whether the end rule ends an active rate on `today` in the household: once the number of deposits
 * is reached, or once today has passed the end date. A rate that ends with its goal is checked when
 * a date is due.
 */
export function endsByRule(rate: ScheduledRate, today: string): boolean {
  if (rate.status === 'ended') return false;
  const { endRule } = rate;
  if (endRule.type === 'count') return rate.executedCount >= endRule.count;
  if (endRule.type === 'date') return today > endRule.date;
  return false;
}
