import type { BookingInfo } from './bookings.js';
import type { GoalInfo } from './goals.js';
import type { HomeSection } from './page-views.js';

/** The overview shows at most this many goals coming due and recent transactions. */
export const OVERVIEW_GOALS_DUE = 3;
export const OVERVIEW_RECENT_BOOKINGS = 5;

/** “Deposits per month” shows this many months, the current one included. */
export const OVERVIEW_DEPOSIT_MONTHS = 6;
/** “Saved over time” shows this many months, the current one included. */
export const OVERVIEW_SAVED_MONTHS = 12;

/** The total balance of the accounts of a household. */
export interface OverviewBalance {
  totalCents: number;
  accountCount: number;
  /** When the oldest balance was set (ISO 8601): how current the total is at worst; `null` without accounts. */
  oldestUpdatedAt: string | null;
}

/** What is saved in the current cycles of all savings goals. */
export interface OverviewSaved {
  totalCents: number;
  goalCount: number;
}

/** The deposits of one month. */
export interface OverviewPaidIn {
  /** `YYYY-MM`: the month of today in the household (ADR 0031). */
  month: string;
  /** The deposits with a booking date in this month, without taking off the withdrawals. */
  totalCents: number;
}

/** A booking with the name of its savings goal. */
export interface OverviewBooking extends BookingInfo {
  goalName: string;
}

/** What was paid in and taken out in one month. */
export interface OverviewDepositMonth {
  /** `YYYY-MM`, by the booking date. */
  month: string;
  depositCents: number;
  /** Never negative. */
  withdrawalCents: number;
}

/** What was saved in all savings goals at the end of a month. */
export interface OverviewSavedMonth {
  /** `YYYY-MM`. */
  month: string;
  /**
   * At the end of the month, in the current month as it is now: then the same as
   * `OverviewSaved.totalCents`. Below 0 only if withdrawals are dated before their deposits.
   */
  totalCents: number;
}

/** What the active savings rates of one goal put aside in a month. */
export interface OverviewGoalRates {
  goalId: string;
  goalName: string;
  monthlyCents: number;
}

/**
 * What the active savings rates put aside in an average month, whatever their rhythm: a year has 52
 * weeks or 365 days, a month is a twelfth of it.
 */
export interface OverviewRates {
  /** Rounded once from all rates, so it can differ by some cents from the sum of the goals. */
  totalCents: number;
  /** Only goals with an active rate, in the order of the list of goals. */
  goals: OverviewGoalRates[];
}

/**
 * What the start page has to know whatever the member switched off (B23): which actions are possible,
 * and whether the household is still empty. `null` is not shared; all three are `null` exactly when
 * the member can see neither the accounts nor the savings goals.
 */
export interface OverviewFacts {
  accountCount: number | null;
  goalCount: number | null;
  /** Whether a savings goal has something saved in its current cycle. */
  hasSavings: boolean | null;
}

/**
 * Answer of `GET /api/households/:hid/overview` (S01): everything the start page shows. A part is
 * `null`, never 0, when the household does not share it with the member or when the member switched
 * its section off (B23); `sections` tells which. If all `facts` are `null`, nothing is shared.
 */
export interface OverviewResponse {
  /**
   * The sections the member has switched on, in the order of the page: a part of one of them that is
   * `null` is not shared. `null` when the member can see neither the accounts nor the savings goals,
   * so there is nothing to show or hide.
   */
  sections: HomeSection[] | null;
  /** Always there, also when every section is switched off. */
  facts: OverviewFacts;
  /** Section `keyFigures`, as the two below. `null` for a member who cannot see the accounts. */
  balance: OverviewBalance | null;
  /** `null` for a member who cannot see the savings goals, as everything below. */
  saved: OverviewSaved | null;
  paidIn: OverviewPaidIn | null;
  /** The goals with the earliest due dates, at most 3, also overdue and reached ones. */
  goalsDue: GoalInfo[] | null;
  /** The newest bookings, at most 5, in the order of the list of bookings. */
  recentBookings: OverviewBooking[] | null;
  /** The current month and the five before, the oldest first; months without bookings are 0. */
  depositsPerMonth: OverviewDepositMonth[] | null;
  /** The current month and the eleven before, the oldest first. */
  savedOverTime: OverviewSavedMonth[] | null;
  /** `null` also for a member who can see the savings goals but not their rates. */
  ratesPerMonth: OverviewRates | null;
}
