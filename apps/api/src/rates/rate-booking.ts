import { ErrorCode, type GoalEvent } from '@fintrack/shared';
import { Logger } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { BookingLedger } from '../bookings/booking-ledger.js';
import { Booking } from '../bookings/booking.entity.js';
import { uuidv7 } from '../common/uuid.js';
import { readSavedGoal } from '../goals/saved-goals.js';
import { ApiException } from '../http/api-exception.js';
import { endsByRule, nextRateDate } from './rate-schedule.js';
import { Rate } from './rate.entity.js';

const logger = new Logger('Rates');

/** What booking the due dates of a rate did. */
export interface RateRun {
  /** The rate as it is stored now. */
  rate: Rate;
  /** What the deposits did to the goal, e.g. `goalReached`. */
  events: GoalEvent[];
  /** How many deposits were booked. */
  booked: number;
  /** The dates of the deposits booked, in order. */
  bookedDates: string[];
  /** Whether the rate ended now. */
  ended: boolean;
}

/** Today in the household (ADR 0031) and the time the bookings are made at. */
export interface RateClock {
  today: string;
  now: Date;
}

/** The ledger refused a deposit because the goal would hold more than the largest amount. */
const isSavedTooHigh = (error: unknown): boolean =>
  error instanceof ApiException &&
  error.code === ErrorCode.VALIDATION_FAILED &&
  error.errors?.['amountCents']?.code === ErrorCode.SAVED_TOO_HIGH;

/**
 * Books the due dates of one rate up to `today` in order (ADR 0025), for create, edit and the
 * daily run. Call it in the transaction that holds the lock of the household, with the rate as it is
 * stored under that lock.
 *
 * - A date d is due when `lastRunOn < d <= today`. Each one is a deposit of the amount on d, made by
 *   the creator of the rate, through the ledger, which keeps the saved amount and the cycles right.
 *   Then `executedCount + 1` and `lastRunOn = d`.
 * - A date that has a booking of the rate already, also a deleted or moved one, is passed without a
 *   second one and not counted.
 * - End rules: `goal` ends before a date once the goal is reached, and with the deposit that reaches
 *   it; `count` once it is reached; `date` once today has passed it. A deposit the ledger refuses
 *   (more than the largest saved amount) ends the rate too. Ending sets `endedAt` to today.
 */
export async function bookDueDates(
  manager: EntityManager,
  stored: Rate,
  { today, now }: RateClock,
): Promise<RateRun> {
  const rate: Rate = { ...stored };
  const { householdId, goalId, id: rateId } = rate;
  const events: GoalEvent[] = [];
  const bookedDates: string[] = [];
  const end = () => Object.assign(rate, { status: 'ended', endedAt: today });

  const reached = async () => {
    const { goal, savedCents } = await readSavedGoal(manager, householdId, goalId);
    return savedCents >= goal.targetCents;
  };

  for (;;) {
    const date = nextRateDate(rate);
    if (date === null || date > today) break;
    if (rate.endRule.type === 'goal' && (await reached())) {
      end();
      break;
    }
    if (await manager.existsBy(Booking, { householdId, rateId, bookingDate: date })) {
      rate.lastRunOn = date;
      continue;
    }
    try {
      const result = await BookingLedger.apply(manager, {
        kind: 'create',
        booking: {
          id: uuidv7(now),
          householdId,
          goalId,
          type: 'in',
          amountCents: rate.amountCents,
          bookingDate: date,
          note: null,
          createdBy: rate.createdBy,
          createdAt: now,
          editedAt: null,
          deletedAt: null,
          source: 'rate',
          rateId,
        },
      });
      events.push(...result.events);
    } catch (error) {
      if (!isSavedTooHigh(error)) throw error;
      // No ids or amounts in the log (ADR 0019).
      logger.warn('A savings rate ended: its deposit would exceed the largest saved amount');
      end();
      break;
    }
    bookedDates.push(date);
    rate.executedCount += 1;
    rate.lastRunOn = date;
    if (rate.endRule.type === 'goal' && (await reached())) {
      end();
      break;
    }
  }
  if (endsByRule(rate, today)) end();

  const { executedCount, lastRunOn, status, endedAt } = rate;
  if (
    executedCount !== stored.executedCount ||
    lastRunOn !== stored.lastRunOn ||
    status !== stored.status
  ) {
    await manager.update(
      Rate,
      { householdId, id: rateId },
      { executedCount, lastRunOn, status, endedAt },
    );
  }
  return { rate, events, booked: bookedDates.length, bookedDates, ended: status !== stored.status };
}
