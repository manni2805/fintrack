// Account fixtures for specs, as the API returns them. Used by specs only.
import {
  type AccountInfo,
  type BookingInfo,
  ErrorCode,
  type GoalInfo,
  type MeResponse,
} from '@fintrack/shared';
import { PRIVATE_ID } from './households';
import { failWith, http, openSignedIn, settle } from './test-app';

/** "Now" of the account specs; give it to `CLOCK`. */
export const NOW = new Date('2026-12-15T10:00:00.000Z');

export const SAVINGS_ID = '0193c000-0000-7000-8000-000000000001';
export const CASH_ID = '0193c000-0000-7000-8000-000000000002';
export const GOAL_ID = '0193c000-0000-7000-8000-0000000000a1';

/** A savings account at ING of the user, set five days ago. */
export const accountInfo = (overrides: Partial<AccountInfo> = {}): AccountInfo => ({
  id: SAVINGS_ID,
  householdId: PRIVATE_ID,
  name: 'Tagesgeld Urlaub',
  type: 'savings',
  bankKey: 'ing',
  bankName: null,
  balanceCents: 845_000,
  balanceUpdatedAt: '2026-12-10T09:00:00.000Z',
  attentionIgnoredAt: null,
  ownedByMe: true,
  createdAt: '2026-12-01T08:00:00.000Z',
  ...overrides,
});

/** Cash without a bank whose balance was not set for more than 30 days. */
export const outdatedCash = (overrides: Partial<AccountInfo> = {}): AccountInfo =>
  accountInfo({
    id: CASH_ID,
    name: 'Spardose',
    type: 'cash',
    bankKey: null,
    balanceCents: 18_000,
    balanceUpdatedAt: '2026-11-03T09:00:00.000Z',
    ...overrides,
  });

export const goalInfo = (overrides: Partial<GoalInfo> = {}): GoalInfo => ({
  id: GOAL_ID,
  householdId: PRIVATE_ID,
  accountId: SAVINGS_ID,
  name: 'Urlaub Portugal',
  icon: 'plane',
  targetCents: 240_000,
  dueDate: null,
  repeatRule: { type: 'none' },
  cycleNo: 1,
  savedCents: 163_000,
  rates: null,
  createdAt: '2026-12-01T08:00:00.000Z',
  ...overrides,
});

export const bookingInfo = (overrides: Partial<BookingInfo> = {}): BookingInfo => ({
  id: '0193c000-0000-7000-8000-0000000000b1',
  householdId: PRIVATE_ID,
  goalId: GOAL_ID,
  cycleNo: 1,
  type: 'in',
  amountCents: 1_000,
  bookingDate: '2026-11-26',
  note: null,
  createdByName: 'Test User',
  source: 'manual',
  rateId: null,
  createdAt: '2026-11-26T08:00:00.000Z',
  editedAt: null,
  ...overrides,
});

/** Opens S07 for `account` and answers what it loads; `null` goals are a 404 (not visible). */
export async function openAccount(
  account: AccountInfo,
  options: { goals?: GoalInfo[] | null; bookings?: BookingInfo[]; user?: MeResponse } = {},
) {
  const page = await openSignedIn(`/accounts/${account.id}`, null, options.user);
  http()
    .expectOne({ method: 'GET', url: `/api/accounts/${account.id}` })
    .flush(account);
  await settle();
  answerAccountParts(account, options.goals, options.bookings);
  await page.refresh();
  return page;
}

/** Answers the goals and the recent bookings of an account. */
export function answerAccountParts(
  account: AccountInfo,
  goals: GoalInfo[] | null = [],
  bookings: BookingInfo[] = [],
): void {
  const goalsUrl = `/api/accounts/${account.id}/goals`;
  const bookingsUrl = `/api/households/${account.householdId}/bookings?accountId=${account.id}&pageSize=5`;
  if (goals === null) {
    failWith(goalsUrl, 404, ErrorCode.NOT_FOUND);
    failWith(bookingsUrl, 404, ErrorCode.NOT_FOUND);
    return;
  }
  http().expectOne(goalsUrl).flush(goals);
  http()
    .expectOne(bookingsUrl)
    .flush({ items: bookings, total: bookings.length, page: 1, pageSize: 5 });
}
