import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ErrorCode, type GoalInfo } from '@fintrack/shared';
import {
  GOAL_ID,
  NOW,
  SAVINGS_ID,
  accountInfo,
  bookingInfo,
  goalInfo,
} from '../../../testing/accounts';
import { cycleInfo, openGoal, rateInfo } from '../../../testing/goals';
import {
  SHARED_ID,
  answerRefresh,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import {
  LEVEL_1,
  click,
  failWith,
  http,
  me,
  openSignedIn,
  provideTestApp,
  textOf,
} from '../../../testing/test-app';
import { SessionService } from '../../core/auth/session.service';
import { CLOCK } from '../../core/clock';
import { routes } from '../../app.routes';

const URL = `/api/goals/${GOAL_ID}`;

const yearly = (overrides: Partial<GoalInfo> = {}) =>
  goalInfo({ dueDate: '2027-01-16', repeatRule: { type: 'yearly' }, cycleNo: 2, ...overrides });

describe('S03 savings goal', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [
        ...provideTestApp({ routes, accounts: [accountInfo()] }),
        { provide: CLOCK, useValue: () => NOW },
      ],
    }),
  );
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
  });

  /** Title, subtitle and value of every row in `root`. */
  const rows = (root: ParentNode | null | undefined) =>
    [...(root?.querySelectorAll('pn-list-row') ?? [])].map((row) =>
      ['.pn-row-title', '.pn-row-sub', '.pn-row-value'].map((part) =>
        textOf(row.querySelector(part)),
      ),
    );
  const section = (root: HTMLElement, title: string) =>
    [...root.querySelectorAll<HTMLElement>('section')].find((part) =>
      textOf(part.querySelector('h2')).includes(title),
    );
  const details = (root: HTMLElement) => rows(section(root, 'Details'));
  const row = (root: ParentNode, title: string) =>
    [...root.querySelectorAll<HTMLButtonElement>('button.pn-row')].find((button) =>
      textOf(button).includes(title),
    );

  it('shows the progress, the due date, the rhythm and the account', async () => {
    const { root } = await openGoal(yearly(), { cycles: [cycleInfo()] });
    expect(root.querySelectorAll(LEVEL_1)).toHaveLength(1);
    expect(textOf(root.querySelector(LEVEL_1))).toBe('Urlaub Portugal');
    const header = textOf(root.querySelector('ft-goal-header-card'));
    for (const text of ['Cycle 2', '67%', '€1,630.00', '€770.00']) expect(header).toContain(text);
    expect(details(root)).toEqual([
      ['Due', '32 days left', '16 January 2027'],
      ['Rhythm', 'Restarts after the payout', 'Yearly'],
      ['Account', 'Tagesgeld Urlaub · ING', ''],
      ['Previous cycles', 'Last paid out: €520.00', '1'],
    ]);
  });

  it('says what a simple goal does not have', async () => {
    const { root } = await openGoal(goalInfo());
    expect(textOf(root.querySelector('ft-goal-header-card'))).not.toContain('Cycle');
    expect(details(root)).toEqual([
      ['Due', '', 'No target date'],
      ['Rhythm', '', 'Doesn’t repeat'],
      ['Account', 'Tagesgeld Urlaub · ING', ''],
    ]);
    expect(section(root, 'Savings rates')).toBeUndefined();
    expect(textOf(section(root, 'Transactions'))).toContain('No transactions yet');
  });

  it('opens the account', async () => {
    const { root } = await openGoal(goalInfo());
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    row(root, 'Account')?.click();
    expect(navigate).toHaveBeenCalledWith(`/accounts/${SAVINGS_ID}`);
  });

  it('leaves out the account for a member who cannot see the accounts', async () => {
    const user = withHouseholds(
      me({}, 'en'),
      [sharedSummary({ role: 'member', canEdit: true })],
      SHARED_ID,
      { shareBalances: false },
    );
    const goal = goalInfo({ householdId: SHARED_ID, accountId: null });
    const { root } = await openGoal(goal, {}, user);
    expect(details(root).map(([title]) => title)).toEqual(['Due', 'Rhythm']);
  });

  it('lists the previous cycles, also once the goal no longer repeats', async () => {
    const { root, refresh } = await openGoal(yearly({ repeatRule: { type: 'none' }, cycleNo: 3 }), {
      cycles: [
        cycleInfo({ cycleNo: 2, paidOutCents: 60_000, endedOn: '2026-11-28', bookingCount: 1 }),
        cycleInfo(),
      ],
    });
    row(root, 'Previous cycles')?.click();
    await refresh();
    const sheet = [...document.querySelectorAll<HTMLElement>('.pn-sheet')].find((e) =>
      textOf(e).includes('Previous cycles'),
    );
    expect(rows(sheet)).toEqual([
      ['Cycle 2', 'Paid out on 28 November · 1 transaction', '€600.00'],
      ['Cycle 1', 'Paid out on 2 January · 13 transactions', '€520.00'],
    ]);
  });

  it('shows the savings rates, read-only', async () => {
    const { root } = await openGoal(goalInfo(), {
      rates: [
        rateInfo(),
        rateInfo({ id: 'r2', endRule: { type: 'never' }, executedCount: 1, bookedCents: 4_500 }),
        rateInfo({ id: 'r3', endRule: { type: 'date', date: '2027-03-31' } }),
        rateInfo({ id: 'r4', endRule: { type: 'count', count: 12 } }),
        rateInfo({ id: 'r5', status: 'ended', endedAt: '2026-11-30', nextDate: null }),
      ],
    });
    const rates = section(root, 'Savings rates');
    const booked = '€495.00 booked in 11 deposits';
    expect(rows(rates)).toEqual([
      ['€45.00 monthly', `Next: 28 Dec · Until the goal ${booked}`, ''],
      ['€45.00 monthly', 'Next: 28 Dec €45.00 booked in 1 deposit', ''],
      ['€45.00 monthly', `Next: 28 Dec · Until 31 Mar 2027 ${booked}`, ''],
      ['€45.00 monthly', `Next: 28 Dec · 12 deposits ${booked}`, ''],
      ['€45.00 monthly', booked, 'Ended'],
    ]);
    expect(rates?.querySelector('button')).toBeNull();
  });

  it('shows the bookings of the current cycle, read-only', async () => {
    const { root } = await openGoal(goalInfo(), {
      bookings: [
        bookingInfo({ source: 'rate', bookingDate: '2026-12-13', amountCents: 4_500 }),
        bookingInfo({ id: 'b2', type: 'out', bookingDate: '2026-11-01' }),
        bookingInfo({ id: 'b3', bookingDate: '2026-12-15' }),
      ],
    });
    const bookings = section(root, 'Transactions');
    expect(rows(bookings)).toEqual([
      ['Savings rate', '2 days ago · Deposit', '+ €45.00'],
      ['Withdrawal', '1 November', '− €10.00'],
      ['Deposit', 'Today', '+ €10.00'],
    ]);
    expect(bookings?.querySelector('button')).toBeNull();
  });

  it('does not exist when the API answers 404, and leads back to the goals', async () => {
    const { root, refresh } = await openSignedIn(`/goals/${GOAL_ID}`);
    failWith(URL, 404, ErrorCode.NOT_FOUND);
    await answerRefresh(me({}, 'en'));
    await refresh();
    const empty = root.querySelector<HTMLElement>('pn-empty-state')!;
    expect(textOf(empty)).toContain('Not found');
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    click(empty, 'Back');
    expect(navigate).toHaveBeenCalledWith('/goals');
  });

  it('goes back to the goals when the user switches to another household', async () => {
    const user = withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()]);
    const { refresh } = await openGoal(goalInfo(), {}, user);
    TestBed.inject(SessionService).updatePreferences({
      ...me().preferences,
      activeHouseholdId: SHARED_ID,
    });
    await refresh();
    expect(TestBed.inject(Router).url).toBe('/goals');
    http().expectOne(`/api/households/${SHARED_ID}/goals`).flush([]);
  });
});
