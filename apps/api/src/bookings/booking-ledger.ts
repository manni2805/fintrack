import { DATE_IN_FUTURE, GOAL_UNKNOWN, type GoalEvent, nextRepeatDate } from '@fintrack/shared';
import type { EntityManager } from 'typeorm';
import { centsTransformer } from '../database/cents.transformer.js';
import { Goal } from '../goals/goal.entity.js';
import { type SavedGoal, readSavedGoals } from '../goals/saved-goals.js';
import { type ApiException, fieldError } from '../http/api-exception.js';
import { type BalanceProblem, rebalance } from './balance.js';
import { Booking } from './booking.entity.js';
import { GoalCycle } from './goal-cycle.entity.js';

/** The values of a booking that the user chooses. */
export type BookingValues = Pick<
  Booking,
  'goalId' | 'type' | 'amountCents' | 'bookingDate' | 'note'
>;

/** A new booking; it goes into the current cycle of its goal. */
interface CreateWrite {
  kind: 'create';
  booking: Omit<Booking, 'cycleNo'>;
}

/** A write of one booking. */
export type LedgerWrite = CreateWrite;

export interface LedgerResult {
  /** The booking as stored now. */
  booking: Booking;
  /** The goals that the write is about, as they are now: the goal of the booking first. */
  goals: SavedGoal[];
  events: GoalEvent[];
}

/** The day after `now` in UTC: by then the day has begun in every time zone. */
const tomorrow = (now: Date) =>
  new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

/**
 * Refuses a booking date later than tomorrow in UTC. The server does not know the day of the user,
 * and tomorrow in UTC is today somewhere.
 */
export function assertNotInFuture(bookingDate: string, now: Date): void {
  if (bookingDate > tomorrow(now)) throw fieldError('bookingDate', DATE_IN_FUTURE);
}

/**
 * The rules of the saved amount and the cycles, in one place for every write of a booking (data
 * model: derived values). Call it inside the transaction of the write, under the lock of the
 * household, after the membership was checked.
 *
 * - The saved amount of a goal is never below 0 nor above `MAX_SAVED_CENTS`, for every goal that a
 *   write touches; only the total of the current cycle counts, not the order of the dates.
 * - A write that takes the saved amount from below the target to it or above reports `goalReached`.
 * - A write that leaves a withdrawal in the current cycle of a repeating goal and brings the saved
 *   amount from above 0 to exactly 0 completes the cycle and starts the next one. Whether the target
 *   was reached does not matter.
 */
export class BookingLedger {
  private readonly events: GoalEvent[] = [];

  private constructor(
    private readonly manager: EntityManager,
    private readonly householdId: string,
  ) {}

  /** Applies one write: checks it, stores the booking and reports the events. */
  static apply(manager: EntityManager, write: LedgerWrite): Promise<LedgerResult> {
    return new BookingLedger(manager, write.booking.householdId).apply(write);
  }

  private async apply(write: LedgerWrite): Promise<LedgerResult> {
    const goals = await this.goals([write.booking.goalId]);
    const target = goals.get(write.booking.goalId);
    if (target === undefined) throw fieldError('goalId', GOAL_UNKNOWN);
    const after: Booking = { ...write.booking, cycleNo: target.goal.cycleNo };

    const saved = new Map<string, number>();
    for (const { goal, savedCents } of goals.values()) {
      const outcome = rebalance(savedCents, null, after.goalId === goal.id ? after : null);
      if ('problem' in outcome) throw this.refusal(outcome.problem);
      saved.set(goal.id, outcome.savedCents);
    }

    await this.manager.insert(Booking, after);
    for (const { goal, savedCents } of goals.values()) {
      const result = saved.get(goal.id) ?? savedCents;
      if (savedCents < goal.targetCents && result >= goal.targetCents) {
        this.events.push({ type: 'goalReached', goalId: goal.id, cycleNo: goal.cycleNo });
      }
      const payout = after.goalId === goal.id && after.type === 'out';
      if (payout && goal.repeatRule.type !== 'none' && savedCents > 0 && result === 0) {
        await this.complete(goal, after);
      }
    }
    return {
      booking: after,
      goals: [...(await this.goals([after.goalId])).values()],
      events: this.events,
    };
  }

  /**
   * Completes the current cycle with `payout` and starts the next one. The due date moves on to the
   * first date of the rhythm, counted from the anchor, after both the old due date and the payout;
   * past the last date there is none.
   */
  private async complete(goal: Goal, payout: Booking): Promise<void> {
    const [{ paid }] = (await this.manager.query(
      `SELECT coalesce(sum(amount_cents), 0)::text AS paid FROM booking
        WHERE household_id = $1 AND goal_id = $2 AND cycle_no = $3 AND type = 'out'
          AND deleted_at IS NULL`,
      [this.householdId, goal.id, goal.cycleNo],
    )) as [{ paid: string }];
    await this.manager.insert(GoalCycle, {
      householdId: this.householdId,
      goalId: goal.id,
      cycleNo: goal.cycleNo,
      dueDate: goal.dueDate,
      paidOutCents: centsTransformer.from(paid) ?? 0,
      endedOn: payout.bookingDate,
      payoutBookingId: payout.id,
    });
    const dueDate =
      goal.dueDate === null
        ? null
        : nextRepeatDate(
            goal.dueAnchor ?? goal.dueDate,
            goal.repeatRule,
            goal.dueDate > payout.bookingDate ? goal.dueDate : payout.bookingDate,
          );
    const cycleNo = goal.cycleNo + 1;
    await this.manager.update(
      Goal,
      { householdId: this.householdId, id: goal.id },
      { cycleNo, dueDate },
    );
    this.events.push({ type: 'cycleRestarted', goalId: goal.id, cycleNo });
  }

  /** What the user is told when the saved amount of a goal would leave its range. */
  private refusal(problem: BalanceProblem): ApiException {
    const { code, ...params } = problem;
    return fieldError('amountCents', code, params);
  }

  /** The goals as they are now, in the given order; missing ones are left out. */
  private async goals(ids: readonly string[]): Promise<Map<string, SavedGoal>> {
    const found = await readSavedGoals(this.manager, this.householdId, { ids });
    return new Map(
      ids.flatMap((id) => found.filter(({ goal }) => goal.id === id).map((saved) => [id, saved])),
    );
  }
}
