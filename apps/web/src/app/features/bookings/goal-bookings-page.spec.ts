import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ErrorCode, type BookingInfo, type GoalCycleInfo, type GoalInfo } from '@fintrack/shared';
import { GOAL_ID, NOW, bookingInfo, goalInfo } from '../../../testing/accounts';
import { someBookings } from '../../../testing/booking-list';
import { answerBooking } from '../../../testing/bookings';
import { cycleInfo } from '../../../testing/goals';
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
  answerCsrf,
  click,
  failWith,
  focused,
  http,
  me,
  openSignedIn,
  provideTestApp,
  settle,
  textOf,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { SessionService } from '../../core/auth/session.service';
import { BookingsService } from '../../core/bookings/bookings.service';
import { CLOCK } from '../../core/clock';

const GOAL = `/api/goals/${GOAL_ID}`;
const PAGE = `/goals/${GOAL_ID}/transactions`;

/** A yearly goal in its third cycle. */
const yearly = (overrides: Partial<GoalInfo> = {}) =>
  goalInfo({ repeatRule: { type: 'yearly' }, dueDate: '2027-01-16', cycleNo: 3, ...overrides });
const cycles = [
  cycleInfo({ cycleNo: 2, endedOn: '2026-01-16', bookingCount: 12 }),
  cycleInfo({ cycleNo: 1, endedOn: '2025-01-16', bookingCount: 1 }),
];

describe('S04 transactions of a savings goal', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [...provideTestApp({ routes }), { provide: CLOCK, useValue: () => NOW }],
    }),
  );
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
  });

  const url = () => TestBed.inject(Router).url;
  const answerGoal = async (goal: GoalInfo, past: GoalCycleInfo[] = cycles) => {
    http().expectOne({ method: 'GET', url: GOAL }).flush(goal);
    await settle();
    if (goal.cycleNo > 1) http().expectOne(`${GOAL}/cycles`).flush(past);
    await settle();
  };
  const answerList = async (query: string, items: BookingInfo[], total = items.length) => {
    http()
      .expectOne(`/api/households/${PRIVATE_ID}/bookings?goalId=${GOAL_ID}&${query}pageSize=10`)
      .flush({ items, total, page: 1, pageSize: 10 });
    await settle();
  };
  async function open(
    goal: GoalInfo,
    sent: string,
    items: BookingInfo[],
    { query = '', total = items.length, user = me({}, 'en') } = {},
  ) {
    const page = await openSignedIn(`${PAGE}${query}`, null, user);
    await answerGoal(goal);
    await page.refresh();
    await answerList(sent, items, total);
    await page.refresh();
    return page;
  }
  const headings = (root: HTMLElement) => [...root.querySelectorAll('section h2')].map(textOf);
  const rows = (root: ParentNode) =>
    [...root.querySelectorAll('pn-list-row')].map((row) =>
      ['.pn-row-title', '.pn-row-sub'].map((part) => textOf(row.querySelector(part))),
    );
  const row = (root: HTMLElement, title: string) =>
    [...root.querySelectorAll<HTMLButtonElement>('button.pn-row')].find((one) =>
      textOf(one).startsWith(title),
    );
  const type = (root: HTMLElement, text: string) =>
    [...root.querySelectorAll<HTMLElement>('pn-segmented [role="radio"]')]
      .find((radio) => textOf(radio) === text)
      ?.click();
  const back = (root: HTMLElement) =>
    root.querySelector<HTMLButtonElement>('ft-page-header button[aria-label="Back"]')?.click();

  it('lists the bookings of a goal that does not repeat, without cycles', async () => {
    const { root } = await open(goalInfo(), 'page=1&', [
      bookingInfo({ id: 'b1' }),
      bookingInfo({ id: 'b2', source: 'rate' }),
    ]);
    expect(textOf(root.querySelector(LEVEL_1))).toBe('Transactions');
    expect(textOf(root.querySelector('.ft-page'))).toContain('Urlaub Portugal');
    expect(headings(root)).toEqual([]);
    expect(textOf(root.querySelector('.ft-booking-list-count'))).toBe('2 transactions');
    expect(rows(root)).toEqual([
      ['Deposit', '26 November'],
      ['Savings rate', '26 November · Deposit'],
    ]);
    expect(textOf(root.querySelector('.pn-tabbar [aria-current="page"]'))).toContain(
      'Savings goals',
    );
  });

  it('shows the current cycle first and reads an earlier one only when it is opened', async () => {
    const { root, refresh } = await open(yearly(), 'cycleNo=3&page=1&', someBookings(10), {
      total: 11,
    });
    expect(headings(root)).toEqual(['Cycle 3 (current)', 'Previous cycles']);
    expect(rows(root.querySelectorAll('section')[1]!)).toEqual([
      ['Cycle 2', 'Paid out on 16 January · 12 transactions'],
      ['Cycle 1', 'Paid out on 16 January 2025 · 1 transaction'],
    ]);

    row(root, 'Cycle 2')?.focus();
    row(root, 'Cycle 2')?.click();
    await refresh();
    expect(url()).toBe(`${PAGE}?cycle=2`);
    expect(textOf(root.querySelector(LEVEL_1))).toBe('Cycle 2');
    expect(document.activeElement).toBe(root.querySelector(LEVEL_1));
    await answerList('cycleNo=2&page=1&', someBookings(10), 12);
    await refresh();
    expect(textOf(root.querySelector('.ft-booking-list-count'))).toBe('12 transactions');
    expect(headings(root)).toEqual([]);

    back(root);
    await refresh();
    expect(url()).toBe(PAGE);
    expect(focused()).toContain('Cycle 2');
    await answerList('cycleNo=3&page=1&', someBookings(1));
  });

  it('shows a cycle at once after a direct visit, and leads from there to all of them', async () => {
    const { root, refresh } = await open(yearly(), 'cycleNo=2&page=1&', someBookings(1), {
      query: '?cycle=2',
    });
    expect(textOf(root.querySelector(LEVEL_1))).toBe('Cycle 2');
    expect(focused()).toBe('nothing');
    back(root);
    await refresh();
    expect(url()).toBe(PAGE);
    await answerList('cycleNo=3&page=1&', someBookings(1));
  });

  it('leads from the current cycle to all of its bookings', async () => {
    const { root, refresh } = await open(yearly(), 'cycleNo=3&page=1&', someBookings(10), {
      total: 11,
    });
    click(root, 'Show all 11');
    await refresh();
    expect(url()).toBe(`${PAGE}?cycle=3`);
    await answerList('cycleNo=3&page=1&', someBookings(10), 11);
  });

  it('groups also a goal in its first cycle, and one that no longer repeats', async () => {
    const { root } = await open(yearly({ cycleNo: 1 }), 'cycleNo=1&page=1&', someBookings(1));
    expect(headings(root)).toEqual(['Cycle 1 (current)']);

    await TestBed.inject(Router).navigateByUrl('/more');
    void TestBed.inject(Router).navigateByUrl(PAGE);
    await settle();
    await answerGoal(yearly({ repeatRule: { type: 'none' } }));
    await answerList('cycleNo=3&page=1&', someBookings(1));
  });

  it('filters by type, also the cycle that is opened next', async () => {
    const { root, refresh } = await open(yearly(), 'cycleNo=3&page=1&', someBookings(2));
    type(root, 'Paid out');
    await refresh();
    expect(url()).toBe(`${PAGE}?type=out`);
    await answerList('cycleNo=3&type=out&page=1&', []);
    await refresh();
    expect(textOf(root.querySelector('pn-empty-state'))).toContain('No results');
    // The API only knows how many bookings of both types a cycle has.
    expect(rows(root.querySelectorAll('section')[1]!)[0]).toEqual([
      'Cycle 2',
      'Paid out on 16 January',
    ]);

    row(root, 'Cycle 2')?.click();
    await refresh();
    expect(url()).toBe(`${PAGE}?cycle=2&type=out`);
    await answerList('cycleNo=2&type=out&page=1&', []);
    await refresh();
    click(root, 'Reset filters');
    await refresh();
    expect(url()).toBe(`${PAGE}?cycle=2`);
    await answerList('cycleNo=2&page=1&', someBookings(1));
  });

  it.each(['0', '4', 'x', '2.5'])('ignores the cycle %s in the address', async (cycle) => {
    const { root } = await open(yearly(), 'cycleNo=3&page=1&', someBookings(1), {
      query: `?cycle=${cycle}&type=both`,
    });
    expect(textOf(root.querySelector(LEVEL_1))).toBe('Transactions');
  });

  it('opens a booking (S05), whose Back returns here, and Back from here leads to the goal', async () => {
    const { root, refresh } = await open(goalInfo(), 'page=1&', someBookings(1));
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    row(root, 'Deposit')?.click();
    await refresh();
    await answerBooking(someBookings(1)[0]!);
    await refresh();
    back(root);
    await refresh();
    expect(url()).toBe(PAGE);
    await answerGoal(goalInfo());
    await refresh();
    await answerList('page=1&', someBookings(1));
    await refresh();

    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    back(root);
    await refresh();
    expect(navigate).toHaveBeenCalledWith(`/goals/${GOAL_ID}`);
  });

  it('follows a booking that comes back and reopens the cycle before', async () => {
    const { root, refresh } = await open(yearly(), 'cycleNo=3&page=1&', []);
    const restoring = TestBed.inject(BookingsService).restore('b1');
    await answerCsrf();
    const goal = yearly({ cycleNo: 2 });
    http()
      .expectOne({ method: 'POST', url: '/api/bookings/b1/restore' })
      .flush({ booking: bookingInfo(), goals: [goal], events: [] });
    await restoring;
    await settle();
    // The list does not wait for the goal, and asks again for its other cycle.
    await answerList('cycleNo=3&page=1&', []);
    await answerGoal(goal, [cycles[1]!]);
    await refresh();
    await answerList('cycleNo=2&page=1&', someBookings(2));
    await refresh();
    expect(headings(root)).toEqual(['Cycle 2 (current)', 'Previous cycles']);
    expect(textOf(root.querySelector('.ft-booking-list-count'))).toBe('2 transactions');
  });

  it('says when nothing was booked yet, without filters', async () => {
    const { root } = await open(goalInfo(), 'page=1&', []);
    expect(textOf(root.querySelector('pn-empty-state'))).toContain('No transactions yet');
    expect(root.querySelector('pn-segmented')).toBeNull();
  });

  it('keeps the types while they are reset', async () => {
    const { root, refresh } = await open(goalInfo(), 'type=in&page=1&', [], { query: '?type=in' });
    click(root, 'Reset filters');
    await refresh();
    expect(root.querySelector('pn-segmented')).not.toBeNull();
    await answerList('page=1&', []);
    await refresh();
    expect(root.querySelector('pn-segmented')).toBeNull();
  });

  it('does not exist when the API answers 404, and leads back to the goals', async () => {
    const { root, refresh } = await openSignedIn(PAGE);
    failWith(GOAL, 404, ErrorCode.NOT_FOUND);
    await answerRefresh(me({}, 'en'));
    await refresh();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    click(root.querySelector<HTMLElement>('ft-load-problem')!, 'Back');
    expect(navigate).toHaveBeenCalledWith('/goals');
  });

  it('leaves the page with a switch of the household', async () => {
    const user = withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()], PRIVATE_ID);
    const { refresh } = await open(goalInfo(), 'page=1&', someBookings(1), {
      query: '?type=',
      user,
    });
    TestBed.inject(SessionService).updatePreferences({
      ...me().preferences,
      activeHouseholdId: SHARED_ID,
    });
    await refresh();
    expect(url()).toBe('/goals');
    http().expectOne(`/api/households/${SHARED_ID}/goals`).flush([]);
  });
});
