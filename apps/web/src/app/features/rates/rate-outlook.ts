import {
  type GoalInfo,
  type RateCreateRequest,
  type RateInfo,
  goalProgress,
  nextRepeatDate,
} from '@fintrack/shared';
import type { Message } from '../../core/api/error-message';
import type { FormatService } from '../../core/format/format.service';

/** What the user chooses for a savings rate. */
export type RateValues = Required<Omit<RateCreateRequest, 'id'>>;

type Progress = Pick<GoalInfo, 'savedCents' | 'targetCents'>;

/** What a savings rate will do once it is saved. */
export interface RateOutlook {
  /** How many deposits are booked at once. */
  dueNow: number;
  /** The date of the next deposit after those; `null` when there is none. */
  next: string | null;
  /** Saving ends the rate at once. */
  ends: boolean;
  /** The rate ends with its goal, which is reached already, so it books nothing more. */
  reached: boolean;
}

/**
 * The last date that `rate` has booked or passed. The API does not answer it, but it is the one
 * before the next date. Only a rate whose dates were changed since its last deposit can be wrong
 * here: it may then have booked a later day already.
 */
function lastDate({ startDate, rhythm, nextDate }: RateInfo, today: string): string | null {
  let last: string | null = null;
  let date: string | null = startDate;
  while (date !== null && date <= today && (nextDate === null || date < nextDate)) {
    last = date;
    date = nextRepeatDate(startDate, rhythm, date);
  }
  return last;
}

/**
 * What saving `values` does, by the rules of the API (ADR 0025), so that the form can say it before:
 * a date after the last one and up to `today` (`rateToday()`) is booked at once. With `rate` it is an
 * edit of that one. The API decides in the end.
 */
export function rateOutlook(
  { amountCents, rhythm, startDate, endRule }: RateValues,
  { savedCents, targetCents }: Progress,
  today: string,
  rate: RateInfo | null = null,
): RateOutlook {
  let last = rate && lastDate(rate, today);
  let dueNow = 0;
  const next = () => {
    const date = last === null ? startDate : nextRepeatDate(startDate, rhythm, last);
    return date !== null && endRule.type === 'date' && date > endRule.date ? null : date;
  };
  const reached = () =>
    endRule.type === 'goal' &&
    goalProgress({ savedCents: savedCents + dueNow * amountCents, targetCents }).reached;
  const ends = () =>
    (endRule.type === 'count' && (rate?.executedCount ?? 0) + dueNow >= endRule.count) ||
    (endRule.type === 'date' && endRule.date < today) ||
    (dueNow > 0 && reached());

  const before = reached();
  for (let date = next(); date !== null && date <= today && !ends(); date = next()) {
    if (before) return { dueNow, next: null, ends: true, reached: true };
    dueNow++;
    last = date;
  }
  return ends()
    ? { dueNow, next: null, ends: true, reached: false }
    : { dueNow, next: next(), ends: false, reached: before };
}

/** The outlook in words: one sentence, and one before it when something is booked at once. */
export function ratePreview(
  { amountCents, rhythm, endRule }: RateValues,
  { dueNow, next, ends, reached }: RateOutlook,
  { goal, isNew, format }: { goal: Progress; isNew: boolean; format: FormatService },
): Message[] {
  const say = (key: string, params: Record<string, unknown> = {}): Message => ({
    key: `rate.preview.${key}`,
    params,
  });
  const booked = dueNow > 0 ? [say(isNew ? 'first' : 'booked', { n: dueNow })] : [];
  if (reached) return [...booked, say('reached')];
  if (ends) return [...booked, say(dueNow > 0 ? 'endsAfter' : 'endsNow')];
  if (next === null) return [...booked, say('last')];
  const rate = format.rate({ amountCents, rhythm });
  const until = {
    ...(endRule.type === 'goal' && { amount: format.money(goal.targetCents) }),
    ...(endRule.type === 'date' && { end: format.date(endRule.date) }),
    ...(endRule.type === 'count' && { n: endRule.count }),
  };
  return [...booked, say(`until.${endRule.type}`, { rate, date: format.date(next), ...until })];
}
