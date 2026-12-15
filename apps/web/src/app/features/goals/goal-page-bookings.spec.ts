import { TestBed } from '@angular/core/testing';
import {
  type BookingInfo,
  type BookingWriteResponse,
  ErrorCode,
  type GoalInfo,
} from '@fintrack/shared';
import { PnToast } from '@manni2805/pane/toast';
import { NOW, accountInfo, bookingInfo, goalInfo } from '../../../testing/accounts';
import {
  type GoalParts,
  answerGoalParts,
  cycleInfo,
  openGoal,
  rateInfo,
} from '../../../testing/goals';
import { PRIVATE_ID, SHARED_ID, sharedSummary, withHouseholds } from '../../../testing/households';
import {
  answerCsrf,
  button,
  choose,
  click,
  failWith,
  focused,
  http,
  me,
  provideTestApp,
  settle,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { CLOCK } from '../../core/clock';
import { BookingsService } from '../../core/bookings/bookings.service';
import { GoalsService } from '../../core/goals/goals.service';

const GOALS = `/api/households/${PRIVATE_ID}/goals`;
const POST = { method: 'POST', url: `/api/households/${PRIVATE_ID}/bookings` };
const portugal = (more: Partial<GoalInfo> = {}) =>
  goalInfo({ savedCents: 8_000, targetCents: 10_000, ...more });
const car = goalInfo({ id: 'car', name: 'Auto', savedCents: 50_000 });

describe('S03 deposit and withdraw', () => {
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

  describe('when a deleted booking comes back (“Undo” on S05)', () => {
    const restore = async (goals: GoalInfo[]) => {
      const restoring = TestBed.inject(BookingsService).restore('b1');
      await answerCsrf();
      http()
        .expectOne({ method: 'POST', url: '/api/bookings/b1/restore' })
        .flush({ booking: bookingInfo(), goals, events: [] });
      await restoring;
    };

    it('reads the goal and its bookings again', async () => {
      const { root, refresh } = await openGoal(portugal({ savedCents: 7_000 }));
      await restore([portugal()]);
      http().expectOne(`/api/goals/${portugal().id}`).flush(portugal());
      await settle();
      answerGoalParts(portugal(), { bookings: [bookingInfo()] });
      await refresh();
      expect(textOf(root.querySelector('ft-goal-header-card'))).toContain('€80.00');
      expect(textOf(root)).toContain('+ €10.00');
    });

    it('does nothing for another goal', async () => {
      await openGoal(portugal());
      await restore([car]);
      http().expectNone(`/api/goals/${portugal().id}`);
    });
  });

  /** Opens S03 for `goal`; `book` does what the user does and answers as the API. */
  async function open(goal = portugal(), parts: GoalParts = {}) {
    const page = await openGoal(goal, parts);
    const toasts = vi.spyOn(TestBed.inject(PnToast), 'show');
    const { root, refresh } = page;
    const start = async (label: 'Deposit' | 'Withdraw') => {
      button(root, label)?.focus();
      click(root, label);
      await refresh();
      http().expectOne(GOALS).flush([goal, car]);
      await refresh();
    };
    const send = async (amount: string) => {
      typeInto(sheet()!, 'amount', amount);
      await refresh();
      sheet()?.querySelector<HTMLButtonElement>('button[type="submit"]')?.click();
      await answerCsrf();
    };
    const answer = async (
      after: GoalInfo,
      booking: Partial<BookingInfo>,
      events: BookingWriteResponse['events'] = [],
    ) => {
      http()
        .expectOne(POST)
        .flush({
          booking: bookingInfo({
            id: 'new',
            goalId: after.id,
            bookingDate: '2026-12-15',
            ...booking,
          }),
          goals: [after],
          events,
        });
      await refresh();
    };
    return {
      ...page,
      toasts,
      start,
      send,
      answer,
      header: () => textOf(root.querySelector('ft-goal-header-card')),
      transactions: () =>
        [...root.querySelectorAll('section:last-of-type pn-list-row')].map(textOf),
    };
  }
  const sheet = () =>
    document.body.querySelector<HTMLElement>('.pn-layer:not([inert]) .pn-sheet') ?? undefined;
  const title = () => textOf(sheet()?.querySelector('h2'));

  describe('buttons', () => {
    it('open the sheet with their type', async () => {
      const { root, start } = await open();
      expect(button(root, 'Deposit')?.getAttribute('aria-haspopup')).toBe('dialog');
      await start('Withdraw');
      expect(title()).toBe('Withdraw');
      expect(textOf(sheet())).toContain('Balance afterwards €80.00');
    });

    it('cannot withdraw where nothing is saved', async () => {
      const { root } = await open(portugal({ savedCents: 0 }));
      expect(button(root, 'Deposit')?.disabled).toBe(false);
      expect(button(root, 'Withdraw')?.disabled).toBe(true);
    });

    it('are disabled offline', async () => {
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      const { root } = await open();
      expect(button(root, 'Deposit')?.disabled).toBe(true);
      expect(button(root, 'Withdraw')?.disabled).toBe(true);
    });

    it('are missing for a member who may only view', async () => {
      const summary = sharedSummary({ role: 'member', canEdit: false });
      const user = withHouseholds(me({}, 'en'), [summary], SHARED_ID);
      const { root } = await openGoal(goalInfo({ householdId: SHARED_ID }), {}, user);
      expect(button(root, 'Deposit')).toBeUndefined();
      expect(button(root, 'Withdraw')).toBeUndefined();
    });
  });

  it('shows a deposit at once, also in the list of goals', async () => {
    const { start, send, answer, header, transactions } = await open(portugal(), {
      bookings: [bookingInfo({ bookingDate: '2026-12-01' })],
    });
    await start('Deposit');
    await send('5');
    await answer(portugal({ savedCents: 8_500 }), { amountCents: 500 });
    expect(header()).toContain('85%');
    expect(header()).toContain('€85.00');
    expect(transactions()).toEqual(['DepositToday+ €5.00', 'Deposit1 December+ €10.00']);
    const listed = TestBed.inject(GoalsService).list();
    expect(listed?.find(({ name }) => name === 'Urlaub Portugal')?.savedCents).toBe(8_500);
  });

  it('keeps its own goal when the deposit went into another one', async () => {
    const { start, send, answer, header, transactions, toasts } = await open();
    await start('Deposit');
    choose(sheet()!, 'Savings goal', 'Auto');
    await send('5');
    await answer({ ...car, savedCents: 50_500 }, { amountCents: 500 });
    expect(header()).toContain('€80.00');
    expect(transactions()).toEqual([]);
    expect(toasts).toHaveBeenCalledWith('Deposit into “Auto” saved', { tone: 'success' });
  });

  it('reads the savings rates again when the goal is reached', async () => {
    const { root, refresh, start, send, answer, header } = await open(portugal(), {
      rates: [rateInfo()],
    });
    await start('Deposit');
    await send('20');
    const reached = portugal({ savedCents: 10_000 });
    const event = { type: 'goalReached' as const, goalId: reached.id, cycleNo: 1 };
    await answer(reached, { amountCents: 2_000 }, [event]);
    expect(header()).toContain('100%');
    http().expectOne(`/api/goals/${reached.id}`).flush(reached);
    await settle();
    answerGoalParts(reached, { rates: [rateInfo({ status: 'ended', nextDate: null })] });
    await refresh();
    expect(textOf(root)).toContain('Ended');
    await vi.waitFor(() => expect(title()).toBe('Goal reached'));
  });

  it('starts the next cycle with the payout, and keeps the keyboard on the page', async () => {
    const yearly = portugal({ repeatRule: { type: 'yearly' }, dueDate: '2027-01-16' });
    const { root, refresh, start, send, answer, header, transactions } = await open(yearly, {
      bookings: [bookingInfo()],
    });
    await start('Withdraw');
    await send('80');
    const next = { ...yearly, savedCents: 0, cycleNo: 2, dueDate: '2028-01-16' };
    const event = { type: 'cycleRestarted' as const, goalId: next.id, cycleNo: 2 };
    await answer(next, { type: 'out', amountCents: 8_000 }, [event]);
    expect(header()).toContain('Cycle 2');
    expect(transactions()).toEqual([]);
    expect(button(root, 'Withdraw')?.disabled).toBe(true);
    expect(focused()).toBe('Deposit');
    http().expectOne(`/api/goals/${next.id}`).flush(next);
    await settle();
    answerGoalParts(next, { cycles: [cycleInfo({ paidOutCents: 8_000 })] });
    await refresh();
    expect(textOf(root)).toContain('Last paid out: €80.00');
  });

  it('reads the goal again when the sheet closes after a failure', async () => {
    const { root, refresh, start, send, header } = await open();
    await start('Deposit');
    await send('5');
    failWith(POST, 500, ErrorCode.INTERNAL_ERROR);
    await refresh();
    sheet()?.querySelector<HTMLElement>('[aria-label="Close"]')?.click();
    await refresh();
    // It was booked after all.
    const after = portugal({ savedCents: 8_500 });
    http().expectOne(`/api/goals/${after.id}`).flush(after);
    await settle();
    answerGoalParts(after, { bookings: [bookingInfo({ amountCents: 500 })] });
    await refresh();
    expect(header()).toContain('€85.00');
    expect(textOf(root)).toContain('+ €5.00');
  });

  it('does not let an older answer overwrite the booking', async () => {
    const { refresh, start, send, answer, header } = await open();
    await start('Deposit');
    await send('1');
    failWith(POST, 500, ErrorCode.INTERNAL_ERROR);
    await refresh();
    sheet()?.querySelector<HTMLElement>('[aria-label="Close"]')?.click();
    await refresh();
    const old = http().expectOne(`/api/goals/${portugal().id}`);
    await start('Deposit');
    typeInto(sheet()!, 'amount', '5');
    await refresh();
    sheet()?.querySelector<HTMLButtonElement>('button[type="submit"]')?.click();
    await settle();
    const after = portugal({ savedCents: 8_500 });
    await answer(after, { amountCents: 500 });
    expect(old.cancelled).toBe(false);
    old.flush(portugal());
    await refresh();
    expect(header()).toContain('€85.00');
    http().expectOne(`/api/goals/${after.id}`).flush(after);
    await settle();
    answerGoalParts(after, { bookings: [bookingInfo({ amountCents: 500 })] });
    await refresh();
    expect(header()).toContain('€85.00');
  });
});
