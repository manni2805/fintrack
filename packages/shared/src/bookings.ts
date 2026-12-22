import { MAX_AMOUNT_CENTS } from './amounts.js';
import type { GoalInfo } from './goals.js';

/** A deposit into a savings goal or a withdrawal from it. Stored, so never rename or remove one. */
export const BOOKING_TYPES = ['in', 'out'] as const;
export type BookingType = (typeof BOOKING_TYPES)[number];

/** Who made a booking: the user, or a savings rate on its due date. Stored, so never rename one. */
export const BOOKING_SOURCES = ['manual', 'rate'] as const;
export type BookingSource = (typeof BOOKING_SOURCES)[number];

/** One booking is between €0.01 and €999,999,999.99; the direction is in its type. */
export const MIN_BOOKING_CENTS = 1;
export const MAX_BOOKING_CENTS = MAX_AMOUNT_CENTS;

/** The saved amount of a goal is never negative and at most €999,999,999.99. */
export const MAX_SAVED_CENTS = MAX_AMOUNT_CENTS;

/** At most 140 characters for the note of a booking, counted in Unicode code points. */
export const BOOKING_NOTE_MAX_LENGTH = 140;

/** “Undo” can restore a deleted booking for this long (`409 RESTORE_WINDOW_ENDED` afterwards). */
export const BOOKING_RESTORE_MINUTES = 10;

/** A filter of the list of bookings takes at most this many values. */
export const BOOKING_FILTER_MAX_VALUES = 100;

/**
 * Field error code on `goalId`: there is no such savings goal in the household. It does not exist or
 * is in another household; the answer does not say which.
 */
export const GOAL_UNKNOWN = 'GOAL_UNKNOWN';

/** Field error code on `amountCents`: a withdrawal is at most what is saved, `params.maxCents`. */
export const WITHDRAWAL_EXCEEDS_SAVED = 'WITHDRAWAL_EXCEEDS_SAVED';

/**
 * Field error code on `bookingDate`: later than tomorrow in UTC. The server does not know the day of
 * the user; by tomorrow it has begun in every time zone.
 */
export const DATE_IN_FUTURE = 'DATE_IN_FUTURE';

/** Field error code on the filter `cycleNo`: cycles belong to a goal, so it needs exactly one. */
export const CYCLE_NEEDS_GOAL = 'CYCLE_NEEDS_GOAL';

/**
 * Field error code on `bookingDate`: the booking was made by a savings rate, and another booking of
 * that rate has this date. Each date of a rate has one booking, also a deleted one.
 */
export const RATE_DATE_TAKEN = 'RATE_DATE_TAKEN';

/** A deposit or withdrawal of a savings goal as every endpoint answers it (S04, S05, S08). */
export interface BookingInfo {
  id: string;
  householdId: string;
  goalId: string;
  /** The cycle of the goal it belongs to. Only the current one counts for the saved amount. */
  cycleNo: number;
  type: BookingType;
  amountCents: number;
  /** `YYYY-MM-DD`. */
  bookingDate: string;
  /** May have several lines; `null` without a note. */
  note: string | null;
  /** `null` once the user who made it has deleted their account (“Deleted user”). */
  createdByName: string | null;
  /** `rate` if a savings rate made it; it stays so after any edit. */
  source: BookingSource;
  /**
   * The savings rate that made it; `null` when made by hand, once the rate is deleted, or for a member
   * who cannot see the rates.
   */
  rateId: string | null;
  /** ISO 8601. */
  createdAt: string;
  /** The last change of a value (ISO 8601), or `null` if there was none. */
  editedAt: string | null;
}

/** One page of `GET /api/households/:hid/bookings`, newest first. */
export interface BookingPage {
  items: BookingInfo[];
  total: number;
  page: number;
  pageSize: number;
}

/** Body of `POST /api/households/:hid/bookings` (B03, B04). */
export interface BookingCreateRequest {
  /** A UUID v7 created on the device (ADR 0017); the same request can be repeated safely. */
  id: string;
  /** A savings goal of the same household. The booking goes into its current cycle. */
  goalId: string;
  type: BookingType;
  amountCents: number;
  /** `YYYY-MM-DD`, at the latest tomorrow in UTC. */
  bookingDate: string;
  /** Trimmed; `null`, missing or blank for no note. */
  note?: string | null;
}

/** Body of `PATCH /api/bookings/:id` (B05): only the fields to change. */
export type BookingUpdateRequest = Partial<Omit<BookingCreateRequest, 'id'>>;

/**
 * What a write did to a savings goal besides changing its amount:
 * - `goalReached`: the saved amount rose from below the target to the target or above it;
 * - `cycleRestarted`: a payout completed the cycle and the next one started;
 * - `cycleReopened`: that payout was deleted and its cycle goes on.
 */
export type GoalEventType = 'goalReached' | 'cycleRestarted' | 'cycleReopened';

export interface GoalEvent {
  type: GoalEventType;
  goalId: string;
  /** The current cycle of the goal after the write. */
  cycleNo: number;
}

/** Answer to deleting a booking. */
export interface BookingDeleteResponse {
  /** The goals the write was about, as they are now: the one of the booking first. */
  goals: GoalInfo[];
  events: GoalEvent[];
}

/** Answer to creating, editing and restoring a booking. */
export interface BookingWriteResponse extends BookingDeleteResponse {
  booking: BookingInfo;
}

/** A completed cycle of a repeating savings goal (S03, S04). */
export interface GoalCycleInfo {
  cycleNo: number;
  /** The due date the goal had in this cycle. */
  dueDate: string | null;
  /** The sum of all withdrawals of the cycle. */
  paidOutCents: number;
  /** The date of the payout that completed it. */
  endedOn: string;
  /**
   * That payout. Deleting it reopens the cycle, if it is the last completed one and the current cycle
   * has no bookings; no other booking of a completed cycle can be deleted.
   */
  payoutBookingId: string;
  bookingCount: number;
}
