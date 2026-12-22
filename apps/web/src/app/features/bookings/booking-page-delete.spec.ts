import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import {
  type BookingInfo,
  ErrorCode,
  type GoalCycleInfo,
  type GoalEvent,
  type GoalInfo,
} from '@fintrack/shared';
import { PnDialog } from '@manni2805/pane/dialog';
import { PnToast } from '@manni2805/pane/toast';
import { GOAL_ID, NOW, bookingInfo, goalInfo } from '../../../testing/accounts';
import { answerBooking, openBooking } from '../../../testing/bookings';
import { answerGoalParts, cycleInfo, openGoal } from '../../../testing/goals';
import { PRIVATE_ID, answerRefresh } from '../../../testing/households';
import {
  LEVEL_1,
  answerCsrf,
  click,
  failWith,
  focused,
  http,
  me,
  provideTestApp,
  settle,
  textOf,
} from '../../../testing/test-app';
import { BookingsService } from '../../core/bookings/bookings.service';
import { CLOCK } from '../../core/clock';
import { routes } from '../../app.routes';

const booking = bookingInfo({ amountCents: 5_000 });
const URL = `/api/bookings/${booking.id}`;
const DELETE = { method: 'DELETE', url: URL };
const GOALS = `/api/households/${PRIVATE_ID}/goals`;
const portugal = goalInfo({ savedCents: 8_000, targetCents: 10_000 });

describe('S05 deleting a transaction', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [...provideTestApp({ routes }), { provide: CLOCK, useValue: () => NOW }],
    }),
  );
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
  });

  type Page = Awaited<ReturnType<typeof openBooking>>;

  /** Chooses “Delete” from the menu; the dialog is answered with `confirmed`. */
  async function remove({ root, refresh }: Page, confirmed = true) {
    const confirm = vi.spyOn(TestBed.inject(PnDialog), 'confirm').mockResolvedValue(confirmed);
    const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
    root.querySelector<HTMLButtonElement>('button[aria-label="More actions"]')?.click();
    await refresh();
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
      .find((item) => textOf(item) === 'Delete')
      ?.click();
    await settle();
    return { confirm, toast, text: () => confirm.mock.calls[0]?.[0].text };
  }
  const deleted = (goal: GoalInfo, events: GoalEvent[] = []) =>
    http()
      .expectOne(DELETE)
      .flush({ goals: [goal], events });
  /** What a toast with “Undo” is shown with. */
  const withUndo = expect.objectContaining({
    tone: 'success',
    action: expect.objectContaining({ label: 'Undo' }) as object,
  }) as object;
  /** Answers S03, which opens after the delete. */
  const answerGoal = async (goal: GoalInfo) => {
    http().expectOne(`/api/goals/${goal.id}`).flush(goal);
    await settle();
    answerGoalParts(goal);
  };

  it('asks, says what is saved afterwards, and does nothing on Cancel', async () => {
    const { confirm } = await remove(await openBooking(booking, { goal: portugal }), false);
    expect(confirm).toHaveBeenCalledExactlyOnceWith({
      title: 'Delete deposit?',
      text: '“Urlaub Portugal” then has €30.00 saved. You can undo this right afterwards.',
      confirmLabel: 'Delete',
      cancelLabel: 'Cancel',
      kind: 'destructive',
    });
    http().expectNone(DELETE);
  });

  it('goes back to the page before, which shows what is left', async () => {
    const page = await openGoal(portugal, { bookings: [booking] });
    const { root, refresh } = page;
    [...root.querySelectorAll<HTMLButtonElement>('button.pn-row')]
      .find((row) => textOf(row).includes('Deposit'))
      ?.click();
    await refresh();
    await answerBooking(booking, { goal: portugal });
    await refresh();

    const { toast } = await remove(page);
    await answerCsrf();
    const left = { ...portugal, savedCents: 3_000 };
    deleted(left);
    await refresh();
    expect(TestBed.inject(Router).url).toBe(`/goals/${GOAL_ID}`);
    await answerGoal(left);
    await refresh();
    expect(textOf(root.querySelector('ft-goal-header-card'))).toContain('€30.00');
    expect(toast.mock.calls).toEqual([['Deposit deleted', withUndo]]);
    // The menu that had the focus is gone with the page.
    expect(document.activeElement).toBe(root.querySelector(LEVEL_1));
  });

  it('comes back with “Undo”, and the page of the goal follows', async () => {
    const page = await openBooking(booking, { goal: portugal });
    await remove(page);
    await answerCsrf();
    const left = { ...portugal, savedCents: 3_000 };
    deleted(left);
    await page.refresh();
    await answerGoal(left);
    await page.refresh();

    const undo = await vi.waitFor(() => {
      const action = document.createElement('button');
      const options = TestBed.inject(PnToast).current()?.action;
      expect(options?.label).toBe('Undo');
      action.onclick = () => options?.onClick?.();
      return action;
    });
    (document.activeElement as HTMLElement | null)?.blur();
    undo.click();
    await settle();
    http()
      .expectOne({ method: 'POST', url: `${URL}/restore` })
      .flush({ booking, goals: [portugal], events: [] });
    await settle();
    await answerGoal(portugal);
    await page.refresh();
    expect(textOf(page.root.querySelector('ft-goal-header-card'))).toContain('€80.00');
    expect(document.activeElement).toBe(page.root.querySelector(LEVEL_1));
  });

  it('is shown again on its own page', async () => {
    const page = await openBooking(booking, { goal: portugal });
    const restoring = TestBed.inject(BookingsService).restore(booking.id);
    await answerCsrf();
    http()
      .expectOne({ method: 'POST', url: `${URL}/restore` })
      .flush({ booking, goals: [portugal], events: [] });
    await restoring;
    await answerBooking({ ...booking, amountCents: 5_100 }, { goal: portugal });
    await page.refresh();
    expect(textOf(page.root.querySelector('.ft-booking-head'))).toContain('€51.00');
  });

  it('goes to the goal after a direct visit', async () => {
    const page = await openBooking({ ...booking, type: 'out' }, { goal: portugal });
    const { confirm, toast } = await remove(page);
    expect(confirm.mock.calls[0]?.[0]).toMatchObject({
      title: 'Delete withdrawal?',
      text: expect.stringContaining('€130.00') as string,
    });
    await answerCsrf();
    deleted({ ...portugal, savedCents: 13_000 });
    await page.refresh();
    expect(TestBed.inject(Router).url).toBe(`/goals/${GOAL_ID}`);
    await answerGoal(portugal);
    expect(toast.mock.calls[0]).toEqual(['Withdrawal deleted', withUndo]);
  });

  it('says that the goal is no longer reached', async () => {
    const reached = { ...portugal, savedCents: 10_000 };
    const { text } = await remove(await openBooking(booking, { goal: reached }), false);
    expect(text()).toContain('“Urlaub Portugal” then has €50.00 saved and is no longer reached.');
  });

  it('does not say so when enough is left', async () => {
    const more = { ...portugal, savedCents: 15_000 };
    const { text } = await remove(await openBooking(booking, { goal: more }), false);
    expect(text()).toContain('then has €100.00 saved.');
  });

  describe('the payout of the cycle before', () => {
    const payout = bookingInfo({ type: 'out', amountCents: 8_000 });
    const next = goalInfo({
      savedCents: 0,
      targetCents: 10_000,
      cycleNo: 2,
      repeatRule: { type: 'yearly' },
    });
    const current = `/api/households/${PRIVATE_ID}/bookings?goalId=${GOAL_ID}&cycleNo=2&pageSize=5`;
    const answerCycle = async (
      cycle: Partial<GoalCycleInfo> = {},
      bookings: BookingInfo[] = [],
    ) => {
      http()
        .expectOne(`/api/goals/${GOAL_ID}/cycles`)
        .flush([cycleInfo({ paidOutCents: 8_000, payoutBookingId: payout.id, ...cycle })]);
      http()
        .expectOne(current)
        .flush({ items: bookings, total: bookings.length, page: 1, pageSize: 5 });
      await settle();
    };

    it('reopens it: the dialog and the toast say so', async () => {
      const page = await openBooking(payout, { goal: next });
      const { text, toast } = await remove(page);
      await answerCycle();
      expect(text()).toBe(
        'Cycle 1 of “Urlaub Portugal” then goes on. You can undo this right afterwards.',
      );
      await answerCsrf();
      const reopened = { ...next, cycleNo: 1, savedCents: 8_000 };
      deleted(reopened, [{ type: 'cycleReopened', goalId: GOAL_ID, cycleNo: 1 }]);
      await page.refresh();
      await answerGoal(reopened);
      expect(toast.mock.calls[0]).toEqual(['Withdrawal deleted – cycle 1 goes on', withUndo]);
    });

    it('says so too when it was not the only withdrawal of the cycle', async () => {
      const { text } = await remove(await openBooking(payout, { goal: next }), false);
      await answerCycle({ paidOutCents: 9_000 });
      expect(text()).toContain('Cycle 1 of “Urlaub Portugal” then goes on.');
    });

    it.each<[string, Partial<GoalCycleInfo>, BookingInfo[]]>([
      ['another withdrawal completed it', { payoutBookingId: 'other' }, []],
      ['the new cycle has bookings', {}, [bookingInfo({ id: 'n', cycleNo: 2 })]],
    ])('does not promise it when %s', async (_, cycle, bookings) => {
      const { text } = await remove(await openBooking(payout, { goal: next }), false);
      await answerCycle(cycle, bookings);
      expect(text()).toBe('You can undo this right afterwards.');
    });

    it('is asked about only once while that is read', async () => {
      const page = await openBooking(payout, { goal: next });
      await remove(page, false);
      const { confirm } = await remove(page, false);
      await answerCycle();
      expect(confirm).toHaveBeenCalledOnce();
    });

    it('asks all the same when that cannot be read', async () => {
      const { text } = await remove(await openBooking(payout, { goal: next }), false);
      failWith(`/api/goals/${GOAL_ID}/cycles`, 500, ErrorCode.INTERNAL_ERROR);
      http().expectOne(current).flush({ items: [], total: 0, page: 1, pageSize: 5 });
      await settle();
      expect(text()).toBe('You can undo this right afterwards.');
    });
  });

  it.each<[ErrorCode, string]>([
    [ErrorCode.DEPOSIT_ALREADY_WITHDRAWN, 'Delete or lower the withdrawal first.'],
    [ErrorCode.SAVED_TOO_HIGH, 'more than a savings goal can hold'],
    [ErrorCode.CYCLE_COMPLETED, 'This cycle is completed, so its transactions stay.'],
  ])('explains the refusal %s in a dialog and reads the page again', async (code, words) => {
    const page = await openBooking(booking, { goal: portugal });
    const { toast } = await remove(page);
    await answerCsrf();
    failWith(DELETE, 409, code);
    await page.refresh();
    const dialog = document.body.querySelector<HTMLElement>('.pn-dialog')!;
    expect(textOf(dialog)).toContain('Not deleted');
    expect(textOf(dialog)).toContain(words);
    expect(toast).not.toHaveBeenCalled();
    await answerBooking(booking, { goal: portugal });
    click(dialog, 'Got it');
    await page.refresh();
    expect(document.body.querySelector('.pn-layer:not([inert]) .pn-dialog')).toBeNull();
    expect(TestBed.inject(Router).url).toBe(`/transactions/${booking.id}`);
  });

  it('is not sent twice while it is on its way', async () => {
    const page = await openBooking(booking, { goal: portugal });
    await remove(page);
    await answerCsrf();
    page.root.querySelector<HTMLButtonElement>('button[aria-label="More actions"]')?.click();
    await page.refresh();
    const items = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
    expect(items.map(({ disabled }) => disabled)).toEqual([true, true]);
    failWith(DELETE, 500, ErrorCode.INTERNAL_ERROR);
    await page.refresh();
  });

  it('shows “Not found” when somebody else has deleted it', async () => {
    const page = await openBooking(booking, { goal: portugal });
    const { toast } = await remove(page);
    await answerCsrf();
    failWith(DELETE, 404, ErrorCode.NOT_FOUND);
    await settle();
    failWith(URL, 404, ErrorCode.NOT_FOUND);
    http().expectOne(GOALS).flush([]);
    await answerRefresh(me({}, 'en'));
    await page.refresh();
    expect(textOf(page.root.querySelector('pn-empty-state'))).toContain('Not found');
    expect(toast.mock.calls[0]?.[0]).toContain('This transaction no longer exists');
  });

  it('was deleted when the second try after a lost answer finds nothing', async () => {
    const page = await openBooking(booking, { goal: portugal });
    const { toast } = await remove(page);
    await answerCsrf();
    http().expectOne(DELETE).error(new ProgressEvent('error'));
    await page.refresh();
    expect(toast.mock.calls[0]?.[1]).toMatchObject({ tone: 'warning' });
    expect(TestBed.inject(Router).url).toBe(`/transactions/${booking.id}`);

    await remove(page);
    failWith(DELETE, 404, ErrorCode.NOT_FOUND);
    await settle();
    http().expectOne(GOALS).flush([portugal]);
    await answerRefresh(me({}, 'en'));
    await page.refresh();
    expect(TestBed.inject(Router).url).toBe(`/goals/${GOAL_ID}`);
    await answerGoal(portugal);
    expect(toast.mock.calls.at(-1)).toEqual(['Deposit deleted', withUndo]);
    expect(focused()).not.toBe('nothing');
  });
});
