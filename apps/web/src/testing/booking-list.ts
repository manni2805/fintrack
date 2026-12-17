// The list of all transactions (S08) for specs. Used by specs only.
import type { BookingInfo, GoalInfo, MeResponse } from '@fintrack/shared';
import { bookingInfo, goalInfo } from './accounts';
import { PRIVATE_ID } from './households';
import { http, me, openSignedIn, settle } from './test-app';

/** `count` deposits with the ids b1, b2 … and €1.00, €2.00 … */
export const someBookings = (count: number, from = 1): BookingInfo[] =>
  Array.from({ length: count }, (_, i) =>
    bookingInfo({ id: `b${from + i}`, amountCents: (from + i) * 100 }),
  );

/** Answers the goals and the years that S08 reads first. */
export async function answerChoices(
  { goals = [goalInfo()], years = [2026, 2025] }: { goals?: GoalInfo[]; years?: number[] } = {},
  householdId = PRIVATE_ID,
): Promise<void> {
  http().expectOne(`/api/households/${householdId}/goals`).flush(goals);
  http().expectOne(`/api/households/${householdId}/bookings/years`).flush(years);
  await settle();
}

/** Answers the bookings that a filter (the query before the page) finds. */
export async function answerBookings(
  filter: string,
  items: BookingInfo[],
  total = items.length,
  householdId = PRIVATE_ID,
): Promise<void> {
  http()
    .expectOne(`/api/households/${householdId}/bookings?${filter}page=1&pageSize=10`)
    .flush({ items, total, page: 1, pageSize: 10 });
  await settle();
}

/** Opens S08 and answers what it reads; `sent` is the filter the app sends, e.g. `type=in&`. */
export async function openList(
  query: string,
  sent: string,
  items: BookingInfo[],
  options: { goals?: GoalInfo[]; years?: number[]; user?: MeResponse; total?: number } = {},
) {
  const user = options.user ?? me({}, 'en');
  const household = user.activeHouseholdId ?? '';
  const page = await openSignedIn(`/transactions${query}`, null, user);
  await answerChoices(options, household);
  await page.refresh();
  await answerBookings(sent, items, options.total, household);
  await page.refresh();
  return page;
}
