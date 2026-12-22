import type { ParamMap, Params } from '@angular/router';
import {
  type AccountInfo,
  BOOKING_FILTER_MAX_VALUES,
  BOOKING_TYPES,
  type GoalInfo,
  MAX_CALENDAR_DATE,
  MIN_CALENDAR_DATE,
  type RateInfo,
} from '@fintrack/shared';
import type { BookingFilter } from '../../core/bookings/bookings.service';

/** The last page the API answers. */
const MAX_PAGE = 1_000_000;
const FIRST_YEAR = Number(MIN_CALENDAR_DATE.slice(0, 4));
const LAST_YEAR = Number(MAX_CALENDAR_DATE.slice(0, 4));
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** What the household of the user has; `null` for accounts or savings rates the user cannot see. */
export interface FilterChoices {
  years: readonly number[];
  accounts: readonly AccountInfo[] | null;
  goals: readonly GoalInfo[];
  rates: readonly RateInfo[] | null;
}

/**
 * The filters of S08 in the address (`/transactions?year=2026&month=12&type=out`), with the names of
 * the API and `rate` for `rateId`: ids and numbers, never a name or an amount. Anybody can write an address, so whatever is
 * not a possible value is left out; `fitFilter()` then checks it against the household.
 */
export function readFilter(params: ParamMap): BookingFilter {
  const type = BOOKING_TYPES.find((one) => one === params.get('type'));
  return {
    ...some('year', wholeNumbers(params.getAll('year'), FIRST_YEAR, LAST_YEAR)),
    ...some('month', wholeNumbers(params.getAll('month'), 1, 12)),
    ...some('accountId', ids(params.getAll('accountId'))),
    ...some('goalId', ids(params.getAll('goalId'))),
    ...some('rateId', ids(params.getAll('rate'))),
    ...(type && { type }),
  };
}

/** The filter as `readFilter()` reads it in the address. */
export function addressParams({ rateId, ...filter }: BookingFilter): Params {
  return { ...filter, ...(rateId && { rate: rateId }) };
}

/** The page in the address, from 1 on. Below 840 px the list shows everything up to that page. */
export function readPage(params: ParamMap): number {
  return wholeNumbers([params.get('page') ?? ''], 1, MAX_PAGE)[0] ?? 1;
}

/** The cycle in the address of S04 (`cycle`), from 1 to the current one of the goal; else `null`. */
export function readCycle(params: ParamMap, current: number): number | null {
  return wholeNumbers([params.get('cycle') ?? ''], 1, current)[0] ?? null;
}

/**
 * Only what the household has: the API answers 404 to an account, goal or savings rate it does not
 * know, and to the accounts and rates of a household that does not share them with the user. A goal has
 * to be on one of the chosen accounts, and a rate belong to one of the chosen goals.
 */
export function fitFilter(filter: BookingFilter, choices: FilterChoices): BookingFilter {
  const accountId = filter.accountId?.filter((id) =>
    choices.accounts?.some((account) => account.id === id),
  );
  const goals = goalsOn(choices.goals, accountId);
  const goalId = filter.goalId?.filter((id) => goals.some((goal) => goal.id === id)) ?? [];
  const rates = ratesOf(choices.rates ?? [], chosenGoals(goals, goalId));
  return filterParams({
    ...filter,
    year: filter.year?.filter((year) => choices.years.includes(year)) ?? [],
    accountId: accountId ?? [],
    goalId,
    rateId: filter.rateId?.filter((id) => rates.some((rate) => rate.id === id)) ?? [],
  });
}

/** The goals on the chosen accounts; all of them when none is chosen. */
export function goalsOn(
  goals: readonly GoalInfo[],
  accountIds: readonly string[] = [],
): readonly GoalInfo[] {
  if (accountIds.length === 0) return goals;
  return goals.filter(({ accountId }) => accountId !== null && accountIds.includes(accountId));
}

/** The goals with the ids; all of them when none is chosen. */
export function chosenGoals(
  goals: readonly GoalInfo[],
  goalIds: readonly string[] = [],
): readonly GoalInfo[] {
  return goalIds.length === 0 ? goals : goals.filter(({ id }) => goalIds.includes(id));
}

/** The savings rates of the goals, in the order of the API. */
export function ratesOf(
  rates: readonly RateInfo[],
  goals: readonly GoalInfo[],
): readonly RateInfo[] {
  const ids = new Set(goals.map(({ id }) => id));
  return rates.filter(({ goalId }) => ids.has(goalId));
}

/** The filter without the empty parts. */
export function filterParams({
  year = [],
  month = [],
  accountId = [],
  goalId = [],
  rateId = [],
  type,
}: BookingFilter): BookingFilter {
  return {
    ...some('year', year),
    ...some('month', month),
    ...some('accountId', accountId),
    ...some('goalId', goalId),
    ...some('rateId', rateId),
    ...(type && { type }),
  };
}

function some<K extends string, V>(key: K, values: readonly V[]): Partial<Record<K, readonly V[]>> {
  return values.length > 0 ? ({ [key]: values } as Record<K, readonly V[]>) : {};
}

function wholeNumbers(values: readonly string[], min: number, max: number): number[] {
  const numbers = values.filter((value) => /^[0-9]{1,7}$/.test(value)).map(Number);
  return distinct(numbers.filter((value) => value >= min && value <= max));
}

function ids(values: readonly string[]): string[] {
  return distinct(values.map((value) => value.toLowerCase()).filter((value) => UUID.test(value)));
}

/** Without repetitions, and at most as many as the API takes. */
function distinct<T>(values: readonly T[]): T[] {
  return [...new Set(values)].slice(0, BOOKING_FILTER_MAX_VALUES);
}
