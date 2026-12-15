import { MAX_AMOUNT_CENTS } from './amounts.js';
import type { GoalIcon } from './goal-icons.js';
import type { GoalRatesSummary } from './rates.js';
import type { RepeatRule } from './repeat-rule.js';

/** At most 60 characters, for the name of a savings goal. */
export const GOAL_NAME_MAX_LENGTH = 60;

/** A household has at most this many savings goals (`409 GOAL_LIMIT_REACHED`). */
export const GOALS_PER_HOUSEHOLD = 100;

/** The target is between €0.01 and €999,999,999.99. */
export const MIN_GOAL_TARGET_CENTS = 1;
export const MAX_GOAL_TARGET_CENTS = MAX_AMOUNT_CENTS;

/**
 * Field error code on `name`: the household already has a savings goal with this name (B01; compared
 * without regard to case).
 */
export const GOAL_NAME_TAKEN = 'GOAL_NAME_TAKEN';

/**
 * Field error code on `accountId`: the user cannot choose this account. It does not exist, is in
 * another household, or the user cannot see the accounts; the answer does not say which.
 */
export const ACCOUNT_UNKNOWN = 'ACCOUNT_UNKNOWN';

/** A savings goal of a household as every endpoint answers it (S02, S03, S07). */
export interface GoalInfo {
  id: string;
  householdId: string;
  /**
   * The account that holds the money, or `null` for a member who can see the goals but not the
   * accounts (`shareBalances` is off). Every goal has an account.
   */
  accountId: string | null;
  name: string;
  icon: GoalIcon;
  targetCents: number;
  /** `YYYY-MM-DD`, or `null` for a goal without a target date. It can be in the past. */
  dueDate: string | null;
  repeatRule: RepeatRule;
  /** The current cycle, from 1. A repeating goal starts the next one after its payout. */
  cycleNo: number;
  /**
   * The deposits minus the withdrawals of the current cycle, from 0 to `MAX_SAVED_CENTS`.
   * `goalProgress()` derives whether the goal is reached.
   */
  savedCents: number;
  /**
   * The savings rates of the goal (S02): how many are active, and the amount and rhythm of the only
   * one. `null` for a member who cannot see the rates.
   */
  rates: GoalRatesSummary | null;
  /** ISO 8601. */
  createdAt: string;
}

/** Body of `POST /api/households/:hid/goals` (B01). */
export interface GoalCreateRequest {
  /** A UUID v7 created on the device (ADR 0017); the same request can be repeated safely. */
  id: string;
  /** 1–60 characters, trimmed; unique in the household without regard to case. */
  name: string;
  icon: GoalIcon;
  /** An account of the same household that the user can see. */
  accountId: string;
  targetCents: number;
  /** `YYYY-MM-DD`; `null` or missing for no target date. */
  dueDate?: string | null;
  /** Default `{ type: 'none' }`. */
  repeatRule?: RepeatRule;
}

/**
 * Body of `PATCH /api/goals/:id` (B02): only the fields to change. A member who cannot see the
 * accounts leaves `accountId` out.
 */
export type GoalUpdateRequest = Partial<Omit<GoalCreateRequest, 'id'>>;
