// Overview fixtures for specs (S01), as `GET /api/households/:hid/overview` answers. Used by specs
// only.
import type { OverviewResponse } from '@fintrack/shared';
import { bookingInfo, goalInfo } from './accounts';

/** The overview of a household that shares everything: two accounts, one goal, one deposit. */
export const overviewInfo = (overrides: Partial<OverviewResponse> = {}): OverviewResponse => ({
  sections: ['keyFigures', 'goalsDue', 'recentBookings'],
  facts: { accountCount: 2, goalCount: 1, hasSavings: true },
  balance: { totalCents: 863_000, accountCount: 2, oldestUpdatedAt: '2026-11-03T09:00:00.000Z' },
  saved: { totalCents: 163_000, goalCount: 1 },
  paidIn: { month: '2026-12', totalCents: 4_500 },
  goalsDue: [goalInfo({ dueDate: '2026-12-30' })],
  recentBookings: [{ ...bookingInfo(), goalName: 'Urlaub Portugal' }],
  depositsPerMonth: null,
  savedOverTime: null,
  ratesPerMonth: null,
  ...overrides,
});

/** What a member sees who can see neither the accounts nor the savings goals. */
export const nothingShared: OverviewResponse = {
  sections: null,
  facts: { accountCount: null, goalCount: null, hasSavings: null },
  balance: null,
  saved: null,
  paidIn: null,
  goalsDue: null,
  recentBookings: null,
  depositsPerMonth: null,
  savedOverTime: null,
  ratesPerMonth: null,
};
