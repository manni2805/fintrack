import { CYCLE_NEEDS_GOAL, canPerform } from '@fintrack/shared';
import { Injectable } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { Account } from '../accounts/account.entity.js';
import { Goal } from '../goals/goal.entity.js';
import { type HouseholdContext, householdNotFound } from '../households/access/household-access.js';
import type { RecordContext } from '../households/access/record-access.js';
import { fieldError } from '../http/api-exception.js';
import { bookingDto } from './booking-dto.js';
import { bookingQuery, namedBookings, readNamedBooking } from './booking-query.js';
import type { BookingDto, BookingListQueryDto, BookingPageDto } from './dto/booking.dto.js';

/** The values once each, in lower case as stored. */
const distinct = (ids: readonly string[] = []) => [...new Set(ids.map((id) => id.toLowerCase()))];

/**
 * Reading the bookings of a household (S04, S05, S08). Deleted bookings are invisible here, also
 * before they are purged.
 */
@Injectable()
export class BookingsService {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * One page of bookings, newest booking date first, then the newest booking. The filters combine
   * with AND; the values of one filter with OR.
   */
  async list(
    { householdId, membership }: HouseholdContext,
    filter: BookingListQueryDto,
  ): Promise<BookingPageDto> {
    const goalIds = distinct(filter.goalId);
    const accountIds = distinct(filter.accountId);
    if (filter.cycleNo !== undefined && goalIds.length !== 1) {
      throw fieldError('cycleNo', CYCLE_NEEDS_GOAL);
    }
    const manager = this.dataSource.manager;
    // A filter value that the user cannot use is like a missing page: 404, as for a path.
    if ((await manager.countBy(Goal, { householdId, id: In(goalIds) })) !== goalIds.length) {
      throw householdNotFound();
    }
    if (accountIds.length > 0) {
      const known =
        canPerform(membership, 'accounts.read') &&
        (await manager.countBy(Account, { householdId, id: In(accountIds) })) === accountIds.length;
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
    if (filter.type !== undefined) query.andWhere('booking.type = :type', { type: filter.type });
    if (filter.cycleNo !== undefined) {
      query.andWhere('booking.cycleNo = :cycleNo', { cycleNo: filter.cycleNo });
    }

    const page = filter.page ?? 1;
    const pageSize = filter.pageSize ?? 10;
    const total = await query.clone().getCount();
    const items = await namedBookings(
      query
        .orderBy('booking.bookingDate', 'DESC')
        .addOrderBy('booking.createdAt', 'DESC')
        .addOrderBy('booking.id', 'DESC')
        .offset((page - 1) * pageSize)
        .limit(pageSize),
    );
    return { items: items.map(bookingDto), total, page, pageSize };
  }

  /** The years in which the household has bookings, newest first, for the filter of S08. */
  async years({ householdId }: HouseholdContext): Promise<number[]> {
    const rows = await bookingQuery(this.dataSource.manager, householdId)
      .select('extract(year FROM booking.bookingDate)::int', 'year')
      .distinct(true)
      .orderBy('year', 'DESC')
      .getRawMany<{ year: number }>();
    return rows.map(({ year }) => year);
  }

  /** One booking; 404 if it was deleted since the guard found it. */
  async read({ householdId, recordId }: RecordContext): Promise<BookingDto> {
    const booking = await readNamedBooking(this.dataSource.manager, householdId, recordId);
    if (booking === undefined) throw householdNotFound();
    return bookingDto(booking);
  }
}
