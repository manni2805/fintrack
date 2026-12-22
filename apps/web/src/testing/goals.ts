// Savings goal fixtures for specs, as the API returns them: the rates and past cycles of the goal
// of `testing/accounts.ts`. Used by specs only.
import type { BookingInfo, GoalCycleInfo, GoalInfo, MeResponse, RateInfo } from '@fintrack/shared';
import { GOAL_ID } from './accounts';
import { http, openSignedIn, settle } from './test-app';

/** €45.00 on the 28th of every month until the goal is reached; 11 deposits so far. */
export const rateInfo = (overrides: Partial<RateInfo> = {}): RateInfo => ({
  id: '0193c000-0000-7000-8000-0000000000c1',
  goalId: GOAL_ID,
  amountCents: 4_500,
  rhythm: { type: 'monthly' },
  startDate: '2026-01-28',
  endRule: { type: 'goal' },
  status: 'active',
  endedAt: null,
  executedCount: 11,
  lastRunOn: '2026-11-28',
  bookedCents: 49_500,
  nextDate: '2026-12-28',
  createdAt: '2026-01-20T08:00:00.000Z',
  ...overrides,
});

/** The withdrawal that completed the first cycle. */
export const PAYOUT_ID = '0193c000-0000-7000-8000-0000000000d1';

/** The first cycle of a yearly goal, paid out in January 2026. */
export const cycleInfo = (overrides: Partial<GoalCycleInfo> = {}): GoalCycleInfo => ({
  cycleNo: 1,
  dueDate: '2026-01-01',
  paidOutCents: 52_000,
  endedOn: '2026-01-02',
  payoutBookingId: PAYOUT_ID,
  bookingCount: 13,
  ...overrides,
});

/** What S03 loads besides the goal; `null` rates when the user cannot see them. */
export interface GoalParts {
  cycles?: GoalCycleInfo[];
  rates?: RateInfo[] | null;
  bookings?: BookingInfo[];
}

/** Opens S03 for `goal` and answers what it loads. */
export async function openGoal(goal: GoalInfo, parts: GoalParts = {}, user?: MeResponse) {
  const page = await openSignedIn(`/goals/${goal.id}`, null, user);
  http()
    .expectOne({ method: 'GET', url: `/api/goals/${goal.id}` })
    .flush(goal);
  await settle();
  answerGoalParts(goal, parts);
  await page.refresh();
  return page;
}

/** Answers the cycles (only asked for from the second one on), the rates and the bookings. */
export function answerGoalParts(
  { id, householdId, cycleNo }: GoalInfo,
  { cycles = [], rates = [], bookings = [] }: GoalParts = {},
): void {
  if (cycleNo > 1) http().expectOne(`/api/goals/${id}/cycles`).flush(cycles);
  if (rates) http().expectOne(`/api/goals/${id}/rates`).flush(rates);
  http()
    .expectOne(`/api/households/${householdId}/bookings?goalId=${id}&cycleNo=${cycleNo}&pageSize=5`)
    .flush({ items: bookings, total: bookings.length, page: 1, pageSize: 5 });
}
