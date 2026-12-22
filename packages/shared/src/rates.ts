import { MAX_AMOUNT_CENTS } from './amounts.js';
import type { GoalEvent } from './bookings.js';
import { calendarDateIn } from './calendar-date.js';
import type { GoalInfo } from './goals.js';
import type { RepeatType, RepeatUnit } from './repeat-rule.js';

/**
 * The time zone of “today” for savings rates (ADR 0025): a due date is booked once it is today or
 * earlier in Berlin, and a new start date may not be before today there.
 */
export const RATES_TIME_ZONE = 'Europe/Berlin';

/** Today for savings rates: the day of the calendar in `RATES_TIME_ZONE` at `now`. */
export function rateToday(now: Date): string {
  return calendarDateIn(RATES_TIME_ZONE, now);
}

/** A savings goal has at most this many active savings rates (`409 RATE_LIMIT_REACHED`). */
export const RATES_PER_GOAL = 10;

/** One deposit of a savings rate is between €0.01 and €999,999,999.99, like a booking. */
export const MIN_RATE_CENTS = 1;
export const MAX_RATE_CENTS = MAX_AMOUNT_CENTS;

/** “After a number of deposits” ends after 1 to 999 of them. */
export const MAX_RATE_END_COUNT = 999;

/** `ended` rates stay visible but are booked and edited no more. Stored, so never rename one. */
export const RATE_STATUSES = ['active', 'ended'] as const;
export type RateStatus = (typeof RATE_STATUSES)[number];

/** When a rate ends: never, when its goal is reached, after a date or a number of deposits. */
export const RATE_END_TYPES = ['never', 'goal', 'date', 'count'] as const;
export type RateEndType = (typeof RATE_END_TYPES)[number];

/** The end of a rate; `date` and `count` belong to their type only. */
export type RateEndRule =
  | { type: 'never' }
  | { type: 'goal' }
  | { type: 'date'; date: string }
  | { type: 'count'; count: number };

/** The rhythm of a rate is a repeat rule like the one of a goal, but never `none`. */
export const RATE_RHYTHM_TYPES = [
  'weekly',
  'monthly',
  'quarterly',
  'halfyearly',
  'yearly',
  'custom',
] as const satisfies readonly Exclude<RepeatType, 'none'>[];

export type RateRhythm =
  | { type: Exclude<RepeatType, 'none' | 'custom'> }
  | { type: 'custom'; every: number; unit: RepeatUnit };

/** Field error code on `startDate`: before today in `RATES_TIME_ZONE`. The past is never booked. */
export const DATE_IN_PAST = 'DATE_IN_PAST';

/** Field error code on `endRule.date`: before the start date of the rate. */
export const END_BEFORE_START = 'END_BEFORE_START';

/**
 * Field error code on `endRule.count`: fewer deposits than were booked already,
 * `params.executedCount`.
 */
export const COUNT_BELOW_EXECUTED = 'COUNT_BELOW_EXECUTED';

/** A savings rate as every endpoint answers it (S03, B06, B07). */
export interface RateInfo {
  id: string;
  goalId: string;
  /** One deposit. */
  amountCents: number;
  rhythm: RateRhythm;
  /** `YYYY-MM-DD`: the first deposit; every date is counted from it. */
  startDate: string;
  endRule: RateEndRule;
  status: RateStatus;
  /** `YYYY-MM-DD`, the day the rate ended, or `null` while it is active. */
  endedAt: string | null;
  /** How many due dates were booked. */
  executedCount: number;
  /**
   * `YYYY-MM-DD`: the last due date the server booked, or `null` before the first one. It stays when
   * that booking is moved, edited or deleted, and when the rate ends; no date up to it is booked again.
   */
  lastRunOn: string | null;
  /** The sum of the bookings of the rate that are not deleted. */
  bookedCents: number;
  /** `YYYY-MM-DD` of the next deposit, or `null` once the rate ended or no date is left. */
  nextDate: string | null;
  /** ISO 8601. */
  createdAt: string;
}

/** Body of `POST /api/goals/:id/rates` (B06). */
export interface RateCreateRequest {
  /** A UUID v7 created on the device (ADR 0017); the same request can be repeated safely. */
  id: string;
  amountCents: number;
  rhythm: RateRhythm;
  /** `YYYY-MM-DD`, today or later in `RATES_TIME_ZONE`. */
  startDate: string;
  /** Default `{ type: 'never' }`. */
  endRule?: RateEndRule;
}

/** Body of `PATCH /api/rates/:id` (B07): only the fields to change. */
export type RateUpdateRequest = Partial<Omit<RateCreateRequest, 'id'>>;

/**
 * Answer to creating, editing and ending a rate: the rate, its goal as it is now and what the
 * deposits booked at once did to it (`goalReached`).
 */
export interface RateWriteResponse {
  rate: RateInfo;
  goals: GoalInfo[];
  events: GoalEvent[];
}

/** The savings rates of a goal in a goal answer (S02: “€45.00 monthly” or “2 savings rates”). */
export interface GoalRatesSummary {
  activeCount: number;
  /** The amount and rhythm of the only active rate, or `null` unless exactly one is active. */
  single: { amountCents: number; rhythm: RateRhythm } | null;
}
