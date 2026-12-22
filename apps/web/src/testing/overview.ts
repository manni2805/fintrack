// Overview fixtures for specs (S01), as `GET /api/households/:hid/overview` answers. Used by specs
// only.
import type {
  OverviewDepositMonth,
  OverviewRates,
  OverviewResponse,
  OverviewSavedMonth,
} from '@fintrack/shared';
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

/** A household without accounts: S01 welcomes the user. */
export const emptyOverview = (): OverviewResponse =>
  overviewInfo({
    facts: { accountCount: 0, goalCount: 0, hasSavings: false },
    balance: { totalCents: 0, accountCount: 0, oldestUpdatedAt: null },
    saved: { totalCents: 0, goalCount: 0 },
    goalsDue: [],
    recentBookings: [],
  });

/** The household of `overviewInfo()` for a user who switched every section off (B23). */
export const everythingOff = (): OverviewResponse => ({
  ...nothingShared,
  sections: [],
  facts: overviewInfo().facts,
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

/** July to December 2026; `booked` has the deposits and withdrawals by the index of the month. */
export const depositMonths = (
  booked: Record<number, [deposits: number, withdrawals: number]> = {},
): OverviewDepositMonth[] =>
  ['07', '08', '09', '10', '11', '12'].map((month, index) => {
    const [depositCents, withdrawalCents] = booked[index] ?? [0, 0];
    return { month: `2026-${month}`, depositCents, withdrawalCents };
  });

/** The rows of the table that each chart of Pane has for screen readers. */
export const chartTables = (root: ParentNode): string[][][] =>
  [...root.querySelectorAll('.pn-chart-table')].map((table) =>
    [...table.querySelectorAll('tbody tr')].map((row) =>
      [...row.children].map((cell) => (cell.textContent ?? '').replace(/\s+/g, ' ').trim()),
    ),
  );

/** January to December 2026; `totals` are the amounts of the last months, 0 before. */
export const savedMonths = (totals: number[]): OverviewSavedMonth[] =>
  Array.from({ length: 12 }, (_, index) => ({
    month: `2026-${String(index + 1).padStart(2, '0')}`,
    totalCents: totals[index - (12 - totals.length)] ?? 0,
  }));

/** Two goals with savings rates; the total is rounded on its own, so it is one cent more. */
export const ratesPerMonth = (): OverviewRates => ({
  totalCents: 6_451,
  goals: [
    { goalId: 'g1', goalName: 'Urlaub Portugal', monthlyCents: 4_500 },
    { goalId: 'g2', goalName: 'Fahrrad', monthlyCents: 1_950 },
  ],
});
