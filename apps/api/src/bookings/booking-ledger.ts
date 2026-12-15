import {
  DATE_IN_FUTURE,
  ErrorCode,
  GOAL_UNKNOWN,
  type GoalEvent,
  nextRepeatDate,
} from '@fintrack/shared';
import type { EntityManager } from 'typeorm';
import { centsTransformer } from '../database/cents.transformer.js';
import { Goal } from '../goals/goal.entity.js';
import { type SavedGoal, readSavedGoals } from '../goals/saved-goals.js';
import { ApiException, fieldError } from '../http/api-exception.js';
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

/** New values for a booking that is not deleted, at the time `at`. */
interface UpdateWrite {
  kind: 'update';
  booking: Booking;
  values: BookingValues;
  at: Date;
}

/** A write of one booking, with the booking as it is stored before it. */
export type LedgerWrite = CreateWrite | UpdateWrite;

export interface LedgerResult {
  /** The booking as stored now. */
  booking: Booking;
  /** The goals that the write is about, as they are now: the goal of the booking first. */
  goals: SavedGoal[];
  events: GoalEvent[];
}

/** Whether new values change a booking. */
const isChanged = (booking: Booking, values: BookingValues): boolean =>
  (Object.keys(values) as (keyof BookingValues)[]).some(
    (field) => values[field] !== booking[field],
  );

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
 * - A booking of a completed cycle keeps its goal, type and amount.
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
    const before = write.kind === 'create' ? null : write.booking;
    const targetId = write.kind === 'update' ? write.values.goalId : write.booking.goalId;
    // The goal of the booking after the write first, then the one it leaves.
    const order = [...new Set([targetId, write.booking.goalId])];
    const goals = await this.goals(order);
    const target = goals.get(targetId);
    if (target === undefined) throw fieldError('goalId', GOAL_UNKNOWN);
    const own = goals.get(write.booking.goalId);
    if (own === undefined) throw new Error('The goal of a stored booking is missing');
    if (write.kind === 'update' && write.booking.cycleNo !== own.goal.cycleNo) {
      return this.updateCompleted(own, write);
    }
    const after = this.afterWrite(write, target.goal.cycleNo);

    const saved = new Map<string, number>();
    for (const { goal, savedCents } of goals.values()) {
      const outcome = rebalance(
        savedCents,
        before?.goalId === goal.id ? before : null,
        after.goalId === goal.id ? after : null,
      );
      if ('problem' in outcome) throw this.refusal(goal.id === after.goalId, outcome.problem);
      saved.set(goal.id, outcome.savedCents);
    }

    await this.store(write, after);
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
    return { booking: after, goals: [...(await this.goals(order)).values()], events: this.events };
  }

  /**
   * The booking as the write leaves it, in the current cycle of its goal. An edit counts as one only
   * if a value changes.
   */
  private afterWrite(write: LedgerWrite, cycleNo: number): Booking {
    if (write.kind === 'create') return { ...write.booking, cycleNo };
    const { booking, values, at } = write;
    return {
      ...booking,
      ...values,
      cycleNo,
      editedAt: isChanged(booking, values) ? at : booking.editedAt,
    };
  }

  private async store(write: LedgerWrite, after: Booking): Promise<void> {
    if (write.kind === 'create') {
      await this.manager.insert(Booking, after);
    } else if (after.editedAt !== write.booking.editedAt) {
      const { goalId, cycleNo, type, amountCents, bookingDate, note, editedAt } = after;
      await this.manager.update(
        Booking,
        { householdId: this.householdId, id: after.id },
        { goalId, cycleNo, type, amountCents, bookingDate, note, editedAt },
      );
    }
  }

  /**
   * Edits a booking of a completed cycle: its date and note may change, its goal, type and amount
   * not. The date of the payout that completed the cycle is the end of the cycle and moves with it;
   * the due date of the goal stays.
   */
  private async updateCompleted(
    own: SavedGoal,
    { booking, values, at }: UpdateWrite,
  ): Promise<LedgerResult> {
    const { goalId, type, amountCents, bookingDate, note } = values;
    if (goalId !== booking.goalId || type !== booking.type || amountCents !== booking.amountCents) {
      throw new ApiException(409, ErrorCode.CYCLE_COMPLETED);
    }
    if (!isChanged(booking, values)) return { booking, goals: [own], events: [] };
    const { householdId } = this;
    const changes = { bookingDate, note, editedAt: at };
    await this.manager.update(Booking, { householdId, id: booking.id }, changes);
    await this.manager.update(
      GoalCycle,
      { householdId, payoutBookingId: booking.id },
      { endedOn: bookingDate },
    );
    return { booking: { ...booking, ...changes }, goals: [own], events: [] };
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

  /**
   * What the user is told when the saved amount of a goal would leave its range: at the amount for
   * the goal the booking is in after the write (`target`), at the goal for the one it leaves.
   */
  private refusal(target: boolean, problem: BalanceProblem): ApiException {
    const { code, ...params } = problem;
    return fieldError(target ? 'amountCents' : 'goalId', code, params);
  }

  /** The goals as they are now, in the given order; missing ones are left out. */
  private async goals(ids: readonly string[]): Promise<Map<string, SavedGoal>> {
    const found = await readSavedGoals(this.manager, this.householdId, { ids });
    return new Map(
      ids.flatMap((id) => found.filter(({ goal }) => goal.id === id).map((saved) => [id, saved])),
    );
  }
}
