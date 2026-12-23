import { TestBed } from '@angular/core/testing';
import { ErrorCode, type GoalInfo, type RateWriteResponse } from '@fintrack/shared';
import { PnDialog } from '@manni2805/pane/dialog';
import { PnToast } from '@manni2805/pane/toast';
import { GOAL_ID, NOW, accountInfo, bookingInfo } from '../../../testing/accounts';
import { type GoalParts, answerGoalParts, openGoal, rateInfo } from '../../../testing/goals';
import {
  PRIVATE_ID,
  SHARED_ID,
  answerRefresh,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import { showLoadingStates, withoutLoadingStates } from '../../../testing/loading-states';
import { insurance, rateAnswer } from '../../../testing/rates';
import {
  answerCsrf,
  blur,
  button,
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
import { SessionService } from '../../core/auth/session.service';
import { CLOCK } from '../../core/clock';

const POST = { method: 'POST', url: `/api/goals/${GOAL_ID}/rates` };
const ADD = 'Add savings rate';

/** The open sheet; one that is leaving is inert. */
const sheet = () =>
  document.body.querySelector<HTMLElement>('.pn-layer:not([inert]) .pn-sheet') ?? undefined;
const title = () => textOf(sheet()?.querySelector('h2'));
const submit = () => sheet()?.querySelector<HTMLButtonElement>('button[type="submit"]')?.click();
const closeSheet = () => sheet()?.querySelector<HTMLElement>('[aria-label="Close"]')?.click();
const rates = (root: HTMLElement) =>
  [...root.querySelectorAll('ft-rate-rows pn-list-row')].map(textOf);

describe('S03 savings rates', () => {
  withoutLoadingStates();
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

  async function open(goal: GoalInfo = insurance(), parts: GoalParts = {}) {
    const page = await openGoal(goal, parts);
    const toasts = vi.spyOn(TestBed.inject(PnToast), 'show');
    return {
      ...page,
      toasts,
      /** Answers everything the page reads. */
      answerAll: async (now: GoalInfo, more: GoalParts) => {
        await settle();
        http()
          .expectOne({ method: 'GET', url: `/api/goals/${now.id}` })
          .flush(now);
        await settle();
        answerGoalParts(now, more);
        await page.refresh();
      },
      /** Opens B06, enters €45.00 and saves; the request waits. */
      add: async () => {
        button(page.root, ADD)?.focus();
        click(page.root, ADD);
        await page.refresh();
        typeInto(sheet()!, 'amount', '45');
        await page.refresh();
        submit();
        await answerCsrf();
      },
      answer: async (answer: RateWriteResponse) => {
        http().expectOne(POST).flush(answer);
        await page.refresh();
      },
    };
  }

  describe('“Add savings rate”', () => {
    it('is there without any rate, too', async () => {
      const { root, refresh } = await open();
      expect(textOf(root)).toContain('No savings rates yet');
      click(root, ADD);
      await refresh();
      expect(title()).toBe(ADD);
      expect(textOf(sheet())).toContain('For “Kfz-Versicherung”.');
    });

    it('is disabled offline', async () => {
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      const { root } = await open();
      expect(button(root, ADD)?.disabled).toBe(true);
    });

    it('is missing, with the empty section, for a member who may only view', async () => {
      const summary = sharedSummary({ role: 'member', canEdit: false });
      const user = withHouseholds(me({}, 'en'), [summary], SHARED_ID);
      const { root } = await openGoal(insurance({ householdId: SHARED_ID }), {}, user);
      expect(button(root, ADD)).toBeUndefined();
      expect(textOf(root)).not.toContain('Savings rates');
    });
  });

  it('shows a new rate at once and gives the focus back', async () => {
    const ended = rateInfo({ id: 'old', status: 'ended', nextDate: null });
    const { root, add, answer, toasts } = await open(insurance(), { rates: [ended] });
    await add();
    await answer(rateAnswer({ executedCount: 0, bookedCents: 0 }));
    expect(sheet()).toBeUndefined();
    expect(rates(root)).toHaveLength(2);
    expect(rates(root)[0]).toContain('Next: 28 Dec');
    expect(rates(root)[1]).toContain('Ended');
    expect(toasts).toHaveBeenCalledExactlyOnceWith('Savings rate added', { tone: 'success' });
    expect(focused()).toBe(ADD);
  });

  it('shows the deposit that was booked at once', async () => {
    const { root, add, answer, answerAll } = await open();
    await add();
    const rate = { executedCount: 1, bookedCents: 4_500 };
    await answer(rateAnswer(rate, { savedCents: 17_500 }));
    expect(textOf(root.querySelector('ft-goal-header-card'))).toContain('€175.00');
    await answerAll(insurance({ savedCents: 17_500 }), {
      rates: [rateInfo(rate)],
      bookings: [bookingInfo({ source: 'rate', amountCents: 4_500, bookingDate: '2026-12-15' })],
    });
    expect(textOf(root.querySelector('ft-booking-rows'))).toContain(
      'Savings rateToday · Deposit+ €45.00',
    );
  });

  it('says so when the rate has ended with its first deposit', async () => {
    const { add, answer, answerAll, toasts } = await open();
    await add();
    const rate = { executedCount: 1, status: 'ended' as const, nextDate: null };
    await answer(rateAnswer(rate));
    await answerAll(insurance(), { rates: [rateInfo(rate)] });
    expect(toasts).toHaveBeenCalledExactlyOnceWith('Saved. The savings rate has ended.', {
      tone: 'success',
    });
  });

  it('congratulates when the first deposit reaches the goal, and offers the payout', async () => {
    const { add, answer, answerAll, toasts, refresh } = await open(
      insurance({ savedCents: 47_500 }),
    );
    await add();
    const rate = { executedCount: 1, status: 'ended' as const, nextDate: null };
    const full = insurance({ savedCents: 52_000 });
    await answer(
      rateAnswer(rate, full, { events: [{ type: 'goalReached', goalId: GOAL_ID, cycleNo: 1 }] }),
    );
    await answerAll(full, { rates: [rateInfo(rate)] });
    await vi.waitFor(() => expect(title()).toBe('Goal reached'));
    expect(toasts).not.toHaveBeenCalled();
    click(sheet()!, 'Pay out now');
    await refresh();
    await refresh();
    http().expectOne(`/api/households/${PRIVATE_ID}/goals`).flush([full]);
    expect(title()).toBe('Withdraw');
  });

  it('reads the page again when the sheet closes after a failure', async () => {
    const { root, add, refresh, answerAll } = await open();
    await add();
    failWith(POST, 500, ErrorCode.INTERNAL_ERROR);
    await refresh();
    expect(textOf(sheet())).toContain('Not saved');
    closeSheet();
    await refresh();
    // It was created after all.
    await answerAll(insurance(), { rates: [rateInfo()] });
    expect(rates(root)).toHaveLength(1);
  });

  it('closes when the goal is gone', async () => {
    const { add, refresh, toasts } = await open();
    await add();
    failWith(POST, 404, ErrorCode.NOT_FOUND);
    await refresh();
    expect(sheet()).toBeUndefined();
    expect(toasts).toHaveBeenCalledExactlyOnceWith(
      'This savings goal no longer exists, or you can no longer see it.',
      { tone: 'warning' },
    );
    failWith({ method: 'GET', url: `/api/goals/${GOAL_ID}` }, 404, ErrorCode.NOT_FOUND);
    http().expectOne(`/api/households/${PRIVATE_ID}/goals`).flush([]);
    await answerRefresh(me({}, 'en'));
    await refresh();
  });

  it('still shows a rate whose sheet was closed while it was on its way', async () => {
    const { root, add, answer, refresh, toasts } = await open();
    await add();
    closeSheet();
    await refresh();
    await answer(rateAnswer({ executedCount: 0 }));
    expect(rates(root)).toHaveLength(1);
    expect(toasts).toHaveBeenCalledWith('Savings rate added', { tone: 'success' });
  });

  describe('opening a rate (B07)', () => {
    const PATCH = { method: 'PATCH', url: `/api/rates/${rateInfo().id}` };
    const ended = { status: 'ended' as const, nextDate: null };
    const rows = (root: HTMLElement) => [
      ...root.querySelectorAll<HTMLButtonElement>('ft-rate-rows button'),
    ];

    /** Opens B07 for the only rate, enters the amount and saves; the request waits. */
    async function edit(amount = '50') {
      const page = await open(insurance(), { rates: [rateInfo()] });
      rows(page.root)[0]?.focus();
      rows(page.root)[0]?.click();
      await page.refresh();
      expect(title()).toBe('Edit savings rate');
      typeInto(sheet()!, 'amount', amount);
      await page.refresh();
      submit();
      await answerCsrf();
      return page;
    }

    it('shows the change at once, and the focus returns to the row', async () => {
      const { root, refresh, toasts } = await edit();
      http()
        .expectOne(PATCH)
        .flush(rateAnswer({ amountCents: 5_000 }));
      await refresh();
      expect(sheet()).toBeUndefined();
      expect(rates(root)[0]).toContain('€50.00 monthly');
      expect(toasts).toHaveBeenCalledExactlyOnceWith('Savings rate saved', { tone: 'success' });
      expect(document.activeElement).toBe(rows(root)[0]);
    });

    it('is not possible for an ended rate', async () => {
      const { root } = await open(insurance(), { rates: [rateInfo(ended)] });
      expect(rates(root)).toHaveLength(1);
      expect(rows(root)).toEqual([]);
    });

    it('is not possible for a member who may only view', async () => {
      const summary = sharedSummary({ role: 'member', canEdit: false });
      const user = withHouseholds(me({}, 'en'), [summary], SHARED_ID);
      const goal = insurance({ householdId: SHARED_ID });
      const { root } = await openGoal(goal, { rates: [rateInfo()] }, user);
      expect(rates(root)).toHaveLength(1);
      expect(rows(root)).toEqual([]);
    });

    it('keeps the focus on the page when the rate ended meanwhile', async () => {
      const { root, refresh, answerAll } = await edit();
      failWith(PATCH, 409, ErrorCode.RATE_ENDED);
      await refresh();
      expect(textOf(sheet())).toContain('This savings rate has ended');
      closeSheet();
      await refresh();
      await answerAll(insurance(), { rates: [rateInfo(ended)] });
      expect(rows(root)).toEqual([]);
      expect(focused()).toBe(ADD);
    });

    it('says that the rate is gone', async () => {
      const { refresh, answerAll, toasts } = await edit();
      failWith(PATCH, 404, ErrorCode.NOT_FOUND);
      await refresh();
      expect(sheet()).toBeUndefined();
      expect(toasts).toHaveBeenCalledExactlyOnceWith(
        'This savings rate no longer exists, or you can no longer see it.',
        { tone: 'warning' },
      );
      http().expectOne(`/api/households/${PRIVATE_ID}/goals`).flush([insurance()]);
      await answerAll(insurance(), {});
      await answerRefresh(me({}, 'en'));
      await refresh();
    });
  });

  describe('“End savings rate”', () => {
    const END = { method: 'POST', url: `/api/rates/${rateInfo().id}/end` };
    const LABEL = 'End savings rate';

    /** Opens B07 for the only rate and presses the button; `confirmed` answers the question. */
    async function end(confirmed: boolean) {
      const page = await open(insurance(), { rates: [rateInfo()] });
      const confirm = vi.spyOn(TestBed.inject(PnDialog), 'confirm').mockResolvedValue(confirmed);
      const row = page.root.querySelector<HTMLButtonElement>('ft-rate-rows button');
      row?.focus();
      row?.click();
      await page.refresh();
      button(sheet()!, LABEL)?.focus();
      click(sheet()!, LABEL);
      await page.refresh();
      return { ...page, confirm };
    }

    it('asks first, and does nothing without a yes', async () => {
      const { confirm } = await end(false);
      expect(confirm).toHaveBeenCalledExactlyOnceWith({
        title: 'End savings rate?',
        text: 'Nothing more is booked. Deposits booked so far stay. You can’t start this savings rate again.',
        confirmLabel: 'End savings rate',
        cancelLabel: 'Cancel',
        kind: 'destructive',
      });
      expect(title()).toBe('Edit savings rate');
      http().expectNone(END);
    });

    it('ends the rate, and the focus stays on the page', async () => {
      const { root, refresh, toasts } = await end(true);
      await answerCsrf();
      http()
        .expectOne(END)
        .flush(rateAnswer({ status: 'ended', nextDate: null }));
      await refresh();
      expect(sheet()).toBeUndefined();
      expect(rates(root)[0]).toContain('Ended');
      expect(root.querySelector('ft-rate-rows button')).toBeNull();
      expect(toasts).toHaveBeenCalledExactlyOnceWith('Savings rate ended', { tone: 'success' });
      expect(focused()).toBe(ADD);
    });

    it('says why it did not work, with the focus back on the button', async () => {
      const { refresh } = await end(true);
      await answerCsrf();
      // The browser takes the focus from the button while it is disabled.
      blur();
      failWith(END, 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      expect(textOf(sheet()?.querySelector('pn-banner[tone="danger"]'))).toContain('Not saved');
      expect(focused()).toBe(LABEL);
    });

    it('gives the focus back also after the loading state was shown', async () => {
      showLoadingStates();
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], shouldAdvanceTime: true });
      onTestFinished(() => void vi.useRealTimers());
      const { refresh } = await end(true);
      await answerCsrf();
      await vi.advanceTimersByTimeAsync(400);
      await refresh();
      blur();
      failWith(END, 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      await vi.advanceTimersByTimeAsync(600);
      await refresh();
      expect(focused()).toBe(LABEL);
    });

    it('is disabled offline, and missing for a new rate', async () => {
      const { root, refresh } = await open(insurance(), { rates: [rateInfo()] });
      click(root, ADD);
      await refresh();
      expect(button(sheet()!, LABEL)).toBeUndefined();
      closeSheet();
      await refresh();
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
      root.querySelector<HTMLButtonElement>('ft-rate-rows button')?.click();
      await refresh();
      expect(button(sheet()!, LABEL)?.disabled).toBe(true);
    });
  });

  it('forgets what was entered when the session ends', async () => {
    const { root, refresh } = await open();
    click(root, ADD);
    await refresh();
    typeInto(sheet()!, 'amount', '45');
    TestBed.inject(SessionService).endLocally();
    await refresh();
    expect(document.body.querySelector('input[name="amount"]')).toBeNull();
  });
});
