import { type HouseholdMembership, canPerform } from '@fintrack/shared';
import type { Booking } from './booking.entity.js';
import type { BookingDto } from './dto/booking.dto.js';

/** A booking with the name of the user who made it, `null` once their account is deleted. */
export interface NamedBooking {
  booking: Booking;
  createdByName: string | null;
}

/**
 * The response for one member: never the id of the user who made the booking, only the name, and the
 * rate only for a member who can see the rates (ADR 0011).
 */
export const bookingDto = (
  { booking, createdByName }: NamedBooking,
  membership: HouseholdMembership,
): BookingDto => ({
  id: booking.id,
  householdId: booking.householdId,
  goalId: booking.goalId,
  cycleNo: booking.cycleNo,
  type: booking.type,
  amountCents: booking.amountCents,
  bookingDate: booking.bookingDate,
  note: booking.note,
  createdByName,
  createdAt: booking.createdAt.toISOString(),
  editedAt: booking.editedAt?.toISOString() ?? null,
  source: booking.source,
  rateId: canPerform(membership, 'rates.read') ? booking.rateId : null,
});
