import type { EntityManager } from 'typeorm';
import { bookingQuery } from '../bookings/booking-query.js';
import { centsTransformer } from '../database/cents.transformer.js';
import type { OverviewDepositMonthDto } from './dto/overview.dto.js';

/** What was booked in a month, by the booking date and in every cycle. */
type MonthSums = Omit<OverviewDepositMonthDto, 'month'>;

/**
 * The sums of every month from `from` (`YYYY-MM`) on that has bookings, by month. There can be one
 * after the current month: a booking may be dated tomorrow.
 */
export async function readMonthSums(
  manager: EntityManager,
  householdId: string,
  from: string,
): Promise<Map<string, MonthSums>> {
  const month = `to_char(booking.booking_date, 'YYYY-MM')`;
  const sum = (type: 'in' | 'out') =>
    `coalesce(sum(booking.amount_cents) FILTER (WHERE booking.type = '${type}'), 0)`;
  const rows = await bookingQuery(manager, householdId)
    .select(month, 'month')
    .addSelect(sum('in'), 'deposits')
    .addSelect(sum('out'), 'withdrawals')
    .andWhere('booking.bookingDate >= CAST(:firstDay AS date)', { firstDay: `${from}-01` })
    .groupBy(month)
    .getRawMany<{ month: string; deposits: string; withdrawals: string }>();
  return new Map(
    rows.map((row) => [
      row.month,
      {
        depositCents: centsTransformer.from(row.deposits) ?? 0,
        withdrawalCents: centsTransformer.from(row.withdrawals) ?? 0,
      },
    ]),
  );
}

/** The deposits and withdrawals of these months; 0 where nothing was booked. */
export const depositsPerMonth = (
  sums: ReadonlyMap<string, MonthSums>,
  months: readonly string[],
): OverviewDepositMonthDto[] =>
  months.map((month) => ({
    month,
    ...(sums.get(month) ?? { depositCents: 0, withdrawalCents: 0 }),
  }));
