import { TestBed } from '@angular/core/testing';
import { ErrorCode, type GoalEvent, type GoalInfo } from '@fintrack/shared';
import { PnToast, type PnToastOptions } from '@manni2805/pane/toast';
import { GOAL_ID, bookingInfo, goalInfo } from '../../../testing/accounts';
import {
  PRIVATE_ID,
  SHARED_ID,
  answerRefresh,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import {
  answerCsrf,
  failWith,
  http,
  me,
  problem,
  provideTestApp,
  settle,
  startSession,
} from '../../../testing/test-app';
import { SessionService } from '../../core/auth/session.service';
import { BookingUndo } from './booking-undo';

const booking = bookingInfo({ amountCents: 5_000 });
const RESTORE = { method: 'POST', url: `/api/bookings/${booking.id}/restore` };

describe('Undo of a deleted transaction', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp() }));
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    http().verify();
  });

  /** A booking was just deleted: the toast offers “Undo”. */
  async function offered(deleted = booking) {
    const user = withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()], PRIVATE_ID);
    await startSession({}, user);
    const toast = TestBed.inject(PnToast);
    const show = vi.spyOn(toast, 'show');
    TestBed.inject(BookingUndo).offer(deleted, 'Deposit deleted');
    await shown();
    const last = () => show.mock.calls.at(-1) as [string, PnToastOptions];
    return {
      user,
      toast,
      show,
      last,
      /** Taps the action as Pane does: the toast leaves first. */
      undo: async () => {
        const action = toast.current()?.action;
        toast.dismiss();
        action?.onClick?.();
        await settle();
      },
    };
  }
  /** Pane shows a toast 60 ms later. */
  const shown = () => new Promise((resolve) => setTimeout(resolve, 80));
  const answer = (goal: GoalInfo, events: GoalEvent[] = []) =>
    http()
      .expectOne(RESTORE)
      .flush({ booking, goals: [goal], events });

  it('is offered long enough to get to it', async () => {
    const { last } = await offered();
    const [message, options] = last();
    expect(message).toBe('Deposit deleted');
    expect(options).toMatchObject({ tone: 'success', action: { label: 'Undo' } });
    expect(options.duration).toBeGreaterThanOrEqual(30_000);
  });

  it.each([
    [booking, 'Deposit restored'],
    [{ ...booking, type: 'out' as const }, 'Withdrawal restored'],
  ])('brings the booking back and says so', async (deleted, message) => {
    const { undo, last } = await offered(deleted);
    await undo();
    await answerCsrf();
    answer(goalInfo());
    await settle();
    expect(last()).toEqual([message, { tone: 'success' }]);
  });

  it('says that the goal starts again when the payout completes its cycle again', async () => {
    const { undo, last } = await offered();
    await undo();
    await answerCsrf();
    answer(goalInfo({ cycleNo: 2, savedCents: 0 }), [
      { type: 'cycleRestarted', goalId: GOAL_ID, cycleNo: 2 },
    ]);
    await settle();
    expect(last()[0]).toBe('Paid out – “Urlaub Portugal” starts again at €0.00');
  });

  it.each([
    [ErrorCode.RESTORE_WINDOW_ENDED, { minutes: 10 }, 'You can only undo deleting for 10 minutes.'],
    [ErrorCode.RESTORE_NOT_POSSIBLE, {}, 'This can’t be undone anymore'],
  ])('says in words why it is too late: %s', async (code, params, words) => {
    const { undo, last } = await offered();
    await undo();
    await answerCsrf();
    http()
      .expectOne(RESTORE)
      .flush({ ...problem(409, code), params }, { status: 409, statusText: 'Error' });
    await settle();
    const [message, options] = last();
    expect(message).toContain(words);
    expect(options.tone).toBe('danger');
    expect(options.action).toBeUndefined();
  });

  it('can be tried again when the server has too much to do', async () => {
    const { undo, last } = await offered();
    await undo();
    await answerCsrf();
    failWith(RESTORE, 429, ErrorCode.RATE_LIMITED, { headers: { 'Retry-After': '5' } });
    await settle();
    expect(last()[0]).toContain('5 seconds');
    expect(last()[1].action?.label).toBe('Undo');
  });

  it('says that the booking is gone', async () => {
    const { undo, last, user } = await offered();
    await undo();
    await answerCsrf();
    failWith(RESTORE, 404, ErrorCode.NOT_FOUND);
    await answerRefresh(user);
    expect(last()[0]).toContain('This transaction no longer exists');
  });

  it('can be tried again after a lost answer', async () => {
    const { undo, last } = await offered();
    await undo();
    await answerCsrf();
    http().expectOne(RESTORE).error(new ProgressEvent('error'));
    await settle();
    expect(last()[1]).toMatchObject({ tone: 'warning', action: { label: 'Undo' } });
    await shown();
    await undo();
    // It was restored by the first try: the API answers it as it is, without events.
    answer(goalInfo());
    await settle();
    expect(last()[0]).toBe('Deposit restored');
  });

  it('is not sent offline, and can be tried again', async () => {
    const { undo, last } = await offered();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    await undo();
    http().expectNone(RESTORE);
    expect(last()[0]).toContain('You are offline');
    expect(last()[1].action?.label).toBe('Undo');
    vi.restoreAllMocks();
    window.dispatchEvent(new Event('online'));
  });

  describe('is not left behind', () => {
    const toShared = () => {
      TestBed.inject(SessionService).updatePreferences({
        ...me().preferences,
        activeHouseholdId: SHARED_ID,
      });
      TestBed.tick();
    };

    it('after the session has ended', async () => {
      const { toast } = await offered();
      TestBed.inject(SessionService).endLocally();
      TestBed.tick();
      expect(toast.current()).toBeNull();
    });

    it('after a switch of the household', async () => {
      const { toast } = await offered();
      toShared();
      expect(toast.current()).toBeNull();
    });

    it('but leaves a newer toast alone', async () => {
      const { toast } = await offered();
      toast.show('Copied');
      await shown();
      toShared();
      expect(toast.current()?.message).toBe('Copied');
    });

    it('when the booking was deleted just before the switch', async () => {
      const { last } = await offered({ ...booking, householdId: SHARED_ID });
      expect(last()).toEqual(['Deposit deleted', { tone: 'success' }]);
    });

    it('and nothing is said about a delete whose answer comes after the sign-out', async () => {
      const { show } = await offered();
      TestBed.inject(SessionService).endLocally();
      TestBed.inject(BookingUndo).offer(booking, 'Deposit deleted');
      expect(show).toHaveBeenCalledOnce();
    });

    it('and an answer that comes after the switch says nothing', async () => {
      const { undo, show } = await offered();
      await undo();
      await answerCsrf();
      toShared();
      http().expectOne(RESTORE).error(new ProgressEvent('error'));
      await settle();
      expect(show).toHaveBeenCalledOnce();
    });
  });
});
