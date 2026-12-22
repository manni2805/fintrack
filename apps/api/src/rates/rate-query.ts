import type { EntityManager } from 'typeorm';
import { Booking } from '../bookings/booking.entity.js';
import { centsTransformer } from '../database/cents.transformer.js';
import type { RateDto } from './dto/rate.dto.js';
import { nextRateDate } from './rate-schedule.js';
import { Rate } from './rate.entity.js';

/** A rate with the sum of its bookings that are not deleted. */
export interface BookedRate {
  rate: Rate;
  bookedCents: number;
}

/** Which rates of the household to read: all of them, those of one goal, or some by id. */
export type RateSelection = 'all' | { goalId: string } | { ids: readonly string[] };

/**
 * Reads rates of one household with what they booked, in the order of S03 and S08: the active ones
 * first, then the ended ones, each by when they were made. A booking that was moved to another goal or
 * edited counts as it is now; a deleted one does not count.
 */
export async function readRates(
  manager: EntityManager,
  householdId: string,
  selection: RateSelection,
): Promise<BookedRate[]> {
  const query = manager
    .getRepository(Rate)
    .createQueryBuilder('rate')
    .addSelect(
      (sum) =>
        sum
          .select('coalesce(sum(booking.amount_cents), 0)')
          .from(Booking, 'booking')
          .where('booking.household_id = rate.household_id')
          .andWhere('booking.rate_id = rate.id')
          .andWhere('booking.deleted_at IS NULL'),
      'booked_cents',
    )
    .where('rate.householdId = :householdId', { householdId });
  if (selection !== 'all') {
    if ('goalId' in selection) {
      query.andWhere('rate.goalId = :goalId', { goalId: selection.goalId });
    } else {
      // The null keeps the list from being empty, which would not be SQL.
      query.andWhere('rate.id IN (:...ids)', { ids: [...selection.ids, null] });
    }
  }
  const { entities, raw } = await query
    .orderBy(`rate.status = 'ended'`)
    .addOrderBy('rate.createdAt')
    .addOrderBy('rate.id')
    .getRawAndEntities<{ rate_id: string; booked_cents: string }>();
  const booked = new Map(raw.map((row) => [row.rate_id, centsTransformer.from(row.booked_cents)]));
  return entities.map((rate) => ({ rate, bookedCents: booked.get(rate.id) ?? 0 }));
}

/** One rate that the caller knows to exist, e.g. under the lock of its household. */
export async function readRate(
  manager: EntityManager,
  householdId: string,
  id: string,
): Promise<BookedRate> {
  const [rate] = await readRates(manager, householdId, { ids: [id] });
  if (rate === undefined) throw new Error('The rate does not exist');
  return rate;
}

/** The answer for a rate; who created it is not in it. */
export const rateDto = ({ rate, bookedCents }: BookedRate): RateDto => ({
  id: rate.id,
  goalId: rate.goalId,
  amountCents: rate.amountCents,
  rhythm: rate.rhythm,
  startDate: rate.startDate,
  endRule: rate.endRule,
  status: rate.status,
  endedAt: rate.endedAt,
  executedCount: rate.executedCount,
  lastRunOn: rate.lastRunOn,
  bookedCents,
  nextDate: nextRateDate(rate),
  createdAt: rate.createdAt.toISOString(),
});
