// Savings goal fixtures for specs, as the API returns them: the rates and past cycles of the goal
// of `testing/accounts.ts`. Used by specs only.
import type { GoalCycleInfo, RateInfo } from '@fintrack/shared';
import { GOAL_ID } from './accounts';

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
  bookedCents: 49_500,
  nextDate: '2026-12-28',
  createdAt: '2026-01-20T08:00:00.000Z',
  ...overrides,
});

/** The first cycle of a yearly goal, paid out in January 2026. */
export const cycleInfo = (overrides: Partial<GoalCycleInfo> = {}): GoalCycleInfo => ({
  cycleNo: 1,
  dueDate: '2026-01-01',
  paidOutCents: 52_000,
  endedOn: '2026-01-02',
  bookingCount: 13,
  ...overrides,
});
