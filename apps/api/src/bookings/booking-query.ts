import type { EntityManager, SelectQueryBuilder } from 'typeorm';
import { AppUser } from '../identity/app-user.entity.js';
import type { NamedBooking } from './booking-dto.js';
import { Booking } from './booking.entity.js';

/**
 * The bookings of one household that are not deleted, with the name of the user who made each one.
 * `where` adds conditions on the alias `booking`.
 */
export function bookingQuery(
  manager: EntityManager,
  householdId: string,
): SelectQueryBuilder<Booking> {
  return manager
    .getRepository(Booking)
    .createQueryBuilder('booking')
    .where('booking.householdId = :householdId', { householdId })
    .andWhere('booking.deletedAt IS NULL');
}

/** The order of every list of bookings: newest booking date first, then the newest booking, then id. */
export const newestFirst = (query: SelectQueryBuilder<Booking>): SelectQueryBuilder<Booking> =>
  query
    .orderBy('booking.bookingDate', 'DESC')
    .addOrderBy('booking.createdAt', 'DESC')
    .addOrderBy('booking.id', 'DESC');

/** Runs a query of {@link bookingQuery} with the names of the users who made the bookings. */
export async function namedBookings(query: SelectQueryBuilder<Booking>): Promise<NamedBooking[]> {
  const { entities, raw } = await query
    .leftJoin(AppUser, 'creator', 'creator.id = booking.createdBy')
    .addSelect('creator.name', 'created_by_name')
    .getRawAndEntities<{ booking_id: string; created_by_name: string | null }>();
  const names = new Map(raw.map((row) => [row.booking_id, row.created_by_name]));
  return entities.map((booking) => ({ booking, createdByName: names.get(booking.id) ?? null }));
}

/** One booking that is not deleted, with the name of who made it. */
export async function readNamedBooking(
  manager: EntityManager,
  householdId: string,
  id: string,
): Promise<NamedBooking | undefined> {
  const [booking] = await namedBookings(
    bookingQuery(manager, householdId).andWhere('booking.id = :id', { id }),
  );
  return booking;
}
