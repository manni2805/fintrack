// The page of one booking (S05) for specs. Used by specs only.
import type { BookingInfo, GoalInfo, MeResponse, RateInfo } from '@fintrack/shared';
import { goalInfo } from './accounts';
import { http, openSignedIn, settle } from './test-app';

/** What S05 loads besides the booking; `null` rates when they are not asked for. */
export interface BookingParts {
  goal?: GoalInfo;
  rates?: RateInfo[] | null;
}

/** Opens S05 for `booking` and answers what it loads. */
export async function openBooking(
  booking: BookingInfo,
  parts: BookingParts = {},
  user?: MeResponse,
) {
  const page = await openSignedIn(`/transactions/${booking.id}`, null, user);
  await answerBooking(booking, parts);
  await page.refresh();
  return page;
}

/** Answers the booking, its goal and, for a booking of a savings rate, the rates of the goal. */
export async function answerBooking(
  booking: BookingInfo,
  {
    goal = goalInfo({ id: booking.goalId, householdId: booking.householdId }),
    rates = null,
  }: BookingParts = {},
): Promise<void> {
  http()
    .expectOne({ method: 'GET', url: `/api/bookings/${booking.id}` })
    .flush(booking);
  await settle();
  http()
    .expectOne({ method: 'GET', url: `/api/goals/${goal.id}` })
    .flush(goal);
  if (rates) http().expectOne(`/api/goals/${goal.id}/rates`).flush(rates);
  await settle();
}
