import { type BookingType, CYCLE_NEEDS_GOAL, canPerform } from '@fintrack/shared';
import { type EntityManager, In, type SelectQueryBuilder } from 'typeorm';
import { Account } from '../accounts/account.entity.js';
import { Goal } from '../goals/goal.entity.js';
import { type HouseholdContext, householdNotFound } from '../households/access/household-access.js';
import { fieldError } from '../http/api-exception.js';
import { Rate } from '../rates/rate.entity.js';
import { bookingQuery } from './booking-query.js';
import type { Booking } from './booking.entity.js';

/** The filters of the list of bookings (S08) and of its export (B11). */
export interface BookingFilter {
  year?: number[];
  month?: number[];
  accountId?: string[];
  goalId?: string[];
  rateId?: string[];
  type?: BookingType;
  cycleNo?: number;
}

/** The values once each, in lower case as stored. */
export const distinctIds = (ids: readonly string[] = []) => [
  ...new Set(ids.map((id) => id.toLowerCase())),
];

/**
 * The bookings that match the filter, not yet ordered. The filters combine with AND; the values of
 * one filter with OR. A goal, account or rate in the filter that the user cannot use is like a
 * missing page: 404, as for a path. A cycle needs exactly one goal.
 */
export async function filteredBookings(
  manager: EntityManager,
  { householdId, membership }: HouseholdContext,
  filter: BookingFilter,
): Promise<SelectQueryBuilder<Booking>> {
  const goalIds = distinctIds(filter.goalId);
  const accountIds = distinctIds(filter.accountId);
  const rateIds = distinctIds(filter.rateId);
  if (filter.cycleNo !== undefined && goalIds.length !== 1) {
    throw fieldError('cycleNo', CYCLE_NEEDS_GOAL);
  }
  if ((await manager.countBy(Goal, { householdId, id: In(goalIds) })) !== goalIds.length) {
    throw householdNotFound();
  }
  if (accountIds.length > 0) {
    const known =
      canPerform(membership, 'accounts.read') &&
      (await manager.countBy(Account, { householdId, id: In(accountIds) })) === accountIds.length;
    if (!known) throw householdNotFound();
  }
  if (rateIds.length > 0) {
    const known =
      canPerform(membership, 'rates.read') &&
      (await manager.countBy(Rate, { householdId, id: In(rateIds) })) === rateIds.length;
    if (!known) throw householdNotFound();
  }

  const query = bookingQuery(manager, householdId);
  if (filter.year !== undefined) {
    query.andWhere('extract(year FROM booking.bookingDate) IN (:...years)', {
      years: filter.year,
    });
  }
  if (filter.month !== undefined) {
    query.andWhere('extract(month FROM booking.bookingDate) IN (:...months)', {
      months: filter.month,
    });
  }
  if (goalIds.length > 0) query.andWhere('booking.goalId IN (:...goalIds)', { goalIds });
  if (accountIds.length > 0) {
    query.andWhere(
      `booking.goalId IN (SELECT g.id FROM goal g
                           WHERE g.household_id = :householdId AND g.account_id IN (:...accountIds))`,
      { accountIds },
    );
  }
  if (rateIds.length > 0) query.andWhere('booking.rateId IN (:...rateIds)', { rateIds });
  if (filter.type !== undefined) query.andWhere('booking.type = :type', { type: filter.type });
  if (filter.cycleNo !== undefined) {
    query.andWhere('booking.cycleNo = :cycleNo', { cycleNo: filter.cycleNo });
  }
  return query;
}
