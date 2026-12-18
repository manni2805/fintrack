import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ErrorCode } from '@fintrack/shared';
import { GOAL_ID, NOW, SAVINGS_ID, accountInfo, goalInfo } from '../../../testing/accounts';
import {
  answerBookings,
  answerChoices,
  openList,
  someBookings,
} from '../../../testing/booking-list';
import { answerBooking } from '../../../testing/bookings';
import {
  PRIVATE_ID,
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
import { routes } from '../../app.routes';
import { SessionService } from '../../core/auth/session.service';
import { CLOCK } from '../../core/clock';
import { BookingLink } from './booking-link';

const OTHER_GOAL = '0193c000-0000-7000-8000-0000000000a2';
const GONE = '0193c000-0000-7000-8000-0000000000ff';
const GOALS = `/api/households/${PRIVATE_ID}/goals`;
const YEARS = `/api/households/${PRIVATE_ID}/bookings/years`;

describe('S08 all transactions', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [
        ...provideTestApp({ routes, accounts: [accountInfo()], years: 'backend' }),
        { provide: CLOCK, useValue: () => NOW },
      ],
    }),
  );
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
  });

  const url = () => TestBed.inject(Router).url;
  const titles = (root: HTMLElement) => [...root.querySelectorAll('.pn-row-title')].map(textOf);
  const back = (root: HTMLElement) =>
    root.querySelector<HTMLButtonElement>('ft-page-header button[aria-label="Back"]')?.click();

  it('shows the bookings of the household with their goals, below the tab of the accounts', async () => {
    const { root } = await openList('', '', someBookings(2));
    expect(root.querySelectorAll(LEVEL_1)).toHaveLength(1);
    expect(textOf(root.querySelector(LEVEL_1))).toBe('Transactions');
    expect(root.querySelector('ft-page-header pn-icon-group ft-notification-bell')).not.toBeNull();
    expect(titles(root)).toEqual(['Urlaub Portugal', 'Urlaub Portugal']);
    expect(textOf(root.querySelector('.pn-tabbar [aria-current="page"]'))).toContain('Accounts');
  });

  it('filters by type, in the address and without a step in the history', async () => {
    const { root, refresh } = await openList('?page=1', '', someBookings(2));
    const segments = [...root.querySelectorAll('pn-segmented [role="radio"]')].map(textOf);
    expect(segments).toEqual(['All', 'Paid in', 'Paid out']);
    const steps = history.length;
    root.querySelectorAll<HTMLElement>('pn-segmented [role="radio"]')[2]?.click();
    await refresh();
    expect(url()).toBe('/transactions?type=out');
    expect(history.length).toBe(steps);
    await answerBookings('type=out&', []);
    await refresh();
    expect(textOf(root.querySelector('pn-empty-state'))).toContain('No results');

    click(root, 'Reset filters');
    await refresh();
    expect(url()).toBe('/transactions');
    expect(root.querySelector('pn-segmented')).not.toBeNull();
    await answerBookings('', someBookings(2));
  });

  it('sends every filter of the address that fits the household', async () => {
    const other = goalInfo({ id: OTHER_GOAL, accountId: 'other' });
    await openList(
      `?year=2026&month=12&accountId=${SAVINGS_ID}&goalId=${GOAL_ID}&goalId=${OTHER_GOAL}&type=in`,
      `year=2026&month=12&accountId=${SAVINGS_ID}&goalId=${GOAL_ID}&type=in&`,
      someBookings(1),
      { goals: [goalInfo(), other] },
    );
  });

  it('does not send what is broken, or unknown in the household', async () => {
    await openList(
      `?year=2019&month=13&accountId=${GONE}&goalId=${GONE}&goalId=x&type=both&sort=1`,
      '',
      someBookings(1),
    );
  });

  it('leaves out the accounts for a member who cannot see them', async () => {
    const user = withHouseholds(
      me({}, 'en'),
      [sharedSummary({ role: 'member', canEdit: false })],
      SHARED_ID,
      { shareBalances: false },
    );
    await openList(`?accountId=${SAVINGS_ID}`, '', someBookings(1), {
      user,
      goals: [goalInfo({ householdId: SHARED_ID, accountId: null })],
    });
  });

  it('says when nothing was booked yet, without filters', async () => {
    const { root } = await openList('', '', [], { years: [] });
    expect(textOf(root.querySelector('pn-empty-state'))).toContain('No transactions yet');
    expect(root.querySelector('pn-segmented')).toBeNull();
  });

  it('opens a booking (S05), whose Back returns to the same list', async () => {
    const { root, refresh } = await openList('?type=in', 'type=in&', someBookings(1));
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    root.querySelector<HTMLButtonElement>('button.pn-row')?.click();
    await refresh();
    await answerBooking(someBookings(1)[0]!);
    await refresh();
    back(root);
    await refresh();
    expect(url()).toBe('/transactions?type=in');
    // Read again, as S05 can have changed everything.
    await answerChoices();
    await refresh();
    await answerBookings('type=in&', []);
    await refresh();
    expect(textOf(root.querySelector('pn-empty-state'))).toContain('No results');
  });

  it('leads back to where it was opened from, otherwise to the accounts', async () => {
    const { root, refresh } = await openSignedIn('/more');
    TestBed.inject(BookingLink).openList({ type: 'in' });
    await refresh();
    await answerChoices();
    await refresh();
    await answerBookings('type=in&', someBookings(1));
    await refresh();
    back(root);
    await refresh();
    expect(url()).toBe('/more');
  });

  it('leads to the accounts after a direct visit', async () => {
    const { root, refresh } = await openList('', '', someBookings(1));
    back(root);
    await refresh();
    expect(url()).toBe('/accounts');
    http().expectOne(YEARS).flush([2026]);
  });

  it('drops the filters with a switch of the household', async () => {
    const user = withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()], PRIVATE_ID);
    const { root, refresh } = await openList(
      `?goalId=${GOAL_ID}`,
      `goalId=${GOAL_ID}&`,
      someBookings(1),
      { user },
    );
    TestBed.inject(SessionService).updatePreferences({
      ...me().preferences,
      activeHouseholdId: SHARED_ID,
    });
    await refresh();
    expect(url()).toBe('/transactions');
    expect(titles(root)).toEqual([]);
    const goals = [goalInfo({ householdId: SHARED_ID, name: 'Sofa' })];
    await answerChoices({ goals }, SHARED_ID);
    await refresh();
    await answerBookings('', someBookings(1), 1, SHARED_ID);
    await refresh();
    expect(titles(root)).toEqual(['Sofa']);
  });

  it('does not exist for a member who cannot see the goals', async () => {
    const user = withHouseholds(
      me({}, 'en'),
      [sharedSummary({ role: 'member', canEdit: false })],
      SHARED_ID,
      { shareGoals: false },
    );
    const { root } = await openSignedIn('/transactions', null, user);
    expect(textOf(root.querySelector('ft-load-problem'))).toContain('Back');
  });

  it('says that it is offline, and that another filter needs a connection', async () => {
    const { root, refresh } = await openList('', '', someBookings(1));
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    await refresh();
    expect(textOf(root.querySelector('pn-banner'))).toContain('You are offline');
    expect(titles(root)).toHaveLength(1);

    root.querySelectorAll<HTMLElement>('pn-segmented [role="radio"]')[1]?.click();
    await refresh();
    http()
      .expectOne(`/api/households/${PRIVATE_ID}/bookings?type=in&page=1&pageSize=10`)
      .error(new ProgressEvent('error'));
    await refresh();
    expect(titles(root)).toEqual([]);
    expect(textOf(root.querySelector('ft-load-problem'))).toContain('Not available offline');
    expect(root.querySelector('pn-segmented')).not.toBeNull();
  });

  it('offers to try again when the goals cannot be read', async () => {
    const { root, refresh } = await openSignedIn('/transactions');
    failWith(GOALS, 500, ErrorCode.INTERNAL_ERROR);
    http().expectOne(YEARS).flush([2026]);
    await refresh();
    click(root, 'Retry');
    await refresh();
    await answerChoices();
    await refresh();
    await answerBookings('', someBookings(1));
    await refresh();
    expect(titles(root)).toHaveLength(1);
  });

  it('works without the years', async () => {
    const { root, refresh } = await openSignedIn('/transactions?year=2026');
    http().expectOne(GOALS).flush([goalInfo()]);
    failWith(YEARS, 500, ErrorCode.INTERNAL_ERROR);
    await refresh();
    await answerBookings('year=2026&', someBookings(1));
    await refresh();
    expect(titles(root)).toHaveLength(1);
  });

  it('drops a goal that was deleted meanwhile', async () => {
    const { root, refresh } = await openSignedIn(`/transactions?goalId=${GOAL_ID}`);
    await answerChoices();
    await refresh();
    failWith(
      `/api/households/${PRIVATE_ID}/bookings?goalId=${GOAL_ID}&page=1&pageSize=10`,
      404,
      ErrorCode.NOT_FOUND,
    );
    await answerRefresh(me({}, 'en'));
    await refresh();
    await answerChoices({ goals: [goalInfo({ id: OTHER_GOAL })] });
    await refresh();
    await answerBookings('', someBookings(1));
    await refresh();
    expect(root.querySelector('ft-load-problem')).toBeNull();
    expect(titles(root)).toEqual(['Deposit']);
  });
});
