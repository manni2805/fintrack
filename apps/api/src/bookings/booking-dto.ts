import type { Booking } from './booking.entity.js';
import type { BookingDto } from './dto/booking.dto.js';

/** A booking with the name of the user who made it, `null` once their account is deleted. */
export interface NamedBooking {
  booking: Booking;
  createdByName: string | null;
}

/** The response: never the id of the user who made the booking, only the name. */
export const bookingDto = ({ booking, createdByName }: NamedBooking): BookingDto => ({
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
});
