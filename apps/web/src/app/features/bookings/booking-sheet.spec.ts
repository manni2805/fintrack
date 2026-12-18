import { TestBed } from '@angular/core/testing';
import {
  type BookingCreateRequest,
  type BookingType,
  type BookingWriteResponse,
  ErrorCode,
  type GoalEvent,
  type GoalInfo,
} from '@fintrack/shared';
import { PnToast } from '@manni2805/pane/toast';
import { GOAL_ID, NOW, bookingInfo, goalInfo } from '../../../testing/accounts';
import { PRIVATE_ID, answerRefresh } from '../../../testing/households';
import {
  answerCsrf,
  button,
  choose,
  click,
  failWith,
  http,
  me,
  provideTestApp,
  settle,
  startSession,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { SessionService } from '../../core/auth/session.service';
import { CLOCK } from '../../core/clock';
import { BookingSheet } from './booking-sheet';

const POST = { method: 'POST', url: `/api/households/${PRIVATE_ID}/bookings` };
const GOALS = `/api/households/${PRIVATE_ID}/goals`;
const portugal = goalInfo({ savedCents: 8_000, targetCents: 10_000 });
const car = goalInfo({ id: 'car', name: 'Auto', savedCents: 50_000, targetCents: 60_000 });

describe('B03 and B04 booking sheet', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [...provideTestApp(), { provide: CLOCK, useValue: () => NOW }],
    }),
  );
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
  });

  /** The sheet of S03 for the goal "Urlaub Portugal"; with `null` the one of S01, without a goal. */
  async function create(goal: GoalInfo | null = portugal) {
    await startSession({}, me({}, 'en'));
    const fixture = TestBed.createComponent(BookingSheet);
    if (goal) fixture.componentRef.setInput('goal', goal);
    const booked: BookingWriteResponse[] = [];
    let outdated = 0;
    fixture.componentInstance.booked.subscribe((answer) => booked.push(answer));
    fixture.componentInstance.outdated.subscribe(() => outdated++);
    const toasts = vi.spyOn(TestBed.inject(PnToast), 'show');
    const refresh = async () => {
      await settle();
      await fixture.whenStable();
    };
    const answerGoals = async (goals = [goal ?? portugal, car]) => {
      http().expectOne(GOALS).flush(goals);
      await refresh();
    };
    await refresh();
    return {
      fixture,
      booked,
      toasts,
      refresh,
      answerGoals,
      outdated: () => outdated,
      start: async (type: BookingType) => {
        fixture.componentInstance.start(type);
        await refresh();
        await answerGoals();
      },
      /** Enters an amount and saves; the request waits for its answer. */
      save: async (amount: string, label = 'Save deposit') => {
        typeInto(sheet()!, 'amount', amount);
        await refresh();
        click(sheet()!, label);
        await answerCsrf();
      },
      answer: async (
        goals: GoalInfo[],
        event?: GoalEvent['type'],
        booking: Partial<BookingCreateRequest> = {},
      ) => {
        const { id: goalId = '', cycleNo = 1 } = goals[0] ?? {};
        http()
          .expectOne(POST)
          .flush({
            booking: bookingInfo({ goalId, ...booking, note: null }),
            goals,
            events: event ? [{ type: event, goalId, cycleNo }] : [],
          });
        await refresh();
      },
    };
  }
  /** The open sheet; one that is leaving is inert. */
  const sheet = () =>
    document.body.querySelector<HTMLElement>('.pn-layer:not([inert]) .pn-sheet') ?? undefined;
  const title = () => textOf(sheet()?.querySelector('h2'));
  const closeSheet = () => sheet()?.querySelector<HTMLElement>('[aria-label="Close"]')?.click();
  const amount = () => sheet()?.querySelector<HTMLInputElement>('input[name="amount"]')?.value;
  const congratulation = () => vi.waitFor(() => expect(title()).toBe('Goal reached'));

  it('is named after the type, also when it is changed', async () => {
    const { start, refresh } = await create();
    expect(sheet()).toBeUndefined();
    await start('out');
    expect(title()).toBe('Withdraw');
    sheet()?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[0]?.click();
    await refresh();
    expect(title()).toBe('Deposit');
    expect(button(sheet()!, 'Save deposit')).toBeDefined();
  });

  it('starts empty each time', async () => {
    const { start, refresh } = await create();
    await start('in');
    typeInto(sheet()!, 'amount', '12');
    closeSheet();
    await refresh();
    expect(sheet()).toBeUndefined();
    await start('in');
    expect(amount()).toBe('');
  });

  it('closes after a booking, hands it on and says so', async () => {
    const { start, save, answer, booked, toasts, outdated } = await create();
    await start('in');
    await save('5');
    await answer([{ ...portugal, savedCents: 8_500 }]);
    expect(sheet()).toBeUndefined();
    expect(booked).toHaveLength(1);
    expect(toasts).toHaveBeenCalledExactlyOnceWith('Deposit saved', { tone: 'success' });
    expect(outdated()).toBe(0);
  });

  it('names the goal when it is not the one of the page', async () => {
    const { start, save, answer, toasts } = await create();
    await start('out');
    choose(sheet()!, 'Savings goal', 'Auto');
    await save('5', 'Save withdrawal');
    await answer([{ ...car, savedCents: 49_500 }], undefined, { type: 'out' });
    expect(toasts).toHaveBeenCalledWith('Withdrawal from “Auto” saved', { tone: 'success' });
  });

  it('says that a repeating goal starts again', async () => {
    const yearly = { ...portugal, repeatRule: { type: 'yearly' as const } };
    const { start, save, answer, toasts } = await create(yearly);
    await start('out');
    await save('80', 'Save withdrawal');
    await answer([{ ...yearly, savedCents: 0, cycleNo: 2 }], 'cycleRestarted', { type: 'out' });
    expect(toasts).toHaveBeenCalledExactlyOnceWith(
      'Paid out – “Urlaub Portugal” starts again at €0.00',
      { tone: 'success' },
    );
  });

  describe('when the goal is reached', () => {
    async function reach() {
      const page = await create();
      const dismiss = vi.spyOn(TestBed.inject(PnToast), 'dismiss');
      await page.start('in');
      await page.save('20');
      await page.answer([{ ...portugal, savedCents: 10_000 }], 'goalReached');
      return { ...page, dismiss };
    }

    it('congratulates once the sheet has gone, without a toast', async () => {
      const { toasts, dismiss } = await reach();
      expect(document.body.querySelectorAll('.pn-sheet')).toHaveLength(1);
      expect(sheet()).toBeUndefined();
      await congratulation();
      expect(document.body.querySelectorAll('.pn-sheet')).toHaveLength(1);
      expect(toasts).not.toHaveBeenCalled();
      expect(dismiss).toHaveBeenCalled();
    });

    it('pays out everything at once', async () => {
      const { refresh, answerGoals } = await reach();
      await congratulation();
      click(sheet()!, 'Pay out now');
      await refresh();
      await refresh();
      await answerGoals([{ ...portugal, savedCents: 10_000 }]);
      expect(title()).toBe('Withdraw');
      expect(amount()).toBe('100.00');
      expect(textOf(sheet())).toContain('Balance afterwards €0.00');
    });

    it('leaves it at that with “Pay out later”', async () => {
      const { refresh } = await reach();
      await congratulation();
      click(sheet()!, 'Pay out later');
      await refresh();
      expect(sheet()).toBeUndefined();
    });

    it('does not show up after the page was left', async () => {
      const { fixture } = await reach();
      fixture.destroy();
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(sheet()).toBeUndefined();
    });

    it('goes with the page', async () => {
      const { fixture, refresh } = await reach();
      await congratulation();
      fixture.destroy();
      await refresh().catch(() => undefined);
      expect(sheet()).toBeUndefined();
    });
  });

  describe('after a failure', () => {
    it('stays open, and the page is read again once it closes', async () => {
      const { start, save, refresh, outdated, toasts } = await create();
      await start('in');
      await save('5');
      failWith(POST, 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      expect(textOf(sheet())).toContain('Not saved');
      expect(outdated()).toBe(0);
      closeSheet();
      await refresh();
      expect(outdated()).toBe(1);
      expect(toasts).not.toHaveBeenCalled();
    });

    it('closes when the goals are gone, says so and reads them again', async () => {
      const { start, save, refresh, answerGoals, outdated, toasts } = await create();
      await start('in');
      await save('5');
      failWith(POST, 404, ErrorCode.NOT_FOUND);
      await refresh();
      expect(sheet()).toBeUndefined();
      await answerGoals();
      await answerRefresh(me({}, 'en'));
      expect(outdated()).toBe(1);
      expect(toasts).toHaveBeenCalledOnce();
      expect(toasts.mock.calls[0]?.[1]).toEqual({ tone: 'warning' });
    });
  });

  describe('closed while a booking is on its way', () => {
    it('still says how it ended', async () => {
      const { start, save, answer, refresh, booked, toasts } = await create();
      await start('in');
      await save('5');
      closeSheet();
      await refresh();
      await new Promise((resolve) => setTimeout(resolve, 500));
      await answer([{ ...portugal, savedCents: 8_500 }]);
      expect(booked).toHaveLength(1);
      expect(toasts).toHaveBeenCalledWith('Deposit saved', { tone: 'success' });
    });

    it('says that it failed', async () => {
      const { start, save, refresh, outdated, toasts } = await create();
      await start('in');
      await save('5');
      closeSheet();
      await refresh();
      failWith(POST, 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      expect(toasts).toHaveBeenCalledExactlyOnceWith(expect.any(String), { tone: 'danger' });
      expect(outdated()).toBe(1);
    });

    it('shows the same form again instead of a second one', async () => {
      const { fixture, start, save, answer, refresh } = await create();
      await start('in');
      await save('5');
      closeSheet();
      await refresh();
      fixture.componentInstance.start('out');
      await refresh();
      expect(title()).toBe('Deposit');
      expect(amount()).toBe('5');
      await answer([{ ...portugal, savedCents: 8_500 }]);
      expect(sheet()).toBeUndefined();
    });
  });

  describe('B05 editing', () => {
    const booking = bookingInfo({ amountCents: 1_000 });
    const URL = `/api/bookings/${booking.id}`;
    const withdrawal = { ...booking, type: 'out' as const };

    /** Opens the sheet for `stored` and saves the amount `text`; the request waits. */
    async function edit(text: string, stored = booking, goal = portugal) {
      const page = await create(goal);
      page.fixture.componentInstance.edit(stored, null);
      await page.refresh();
      http().expectOne(URL).flush(stored);
      await page.answerGoals();
      expect(title()).toBe('Edit transaction');
      await page.save(text, 'Save changes');
      return {
        ...page,
        answerEdit: async (goals: GoalInfo[], events: GoalEvent[] = [], more = {}) => {
          http()
            .expectOne({ method: 'PATCH', url: URL })
            .flush({ booking: { ...stored, ...more }, goals, events });
          await page.refresh();
        },
      };
    }

    it('closes, hands the booking on and says so', async () => {
      const { answerEdit, booked, toasts } = await edit('12');
      await answerEdit([{ ...portugal, savedCents: 8_200 }]);
      expect(sheet()).toBeUndefined();
      expect(booked).toHaveLength(1);
      expect(toasts).toHaveBeenCalledExactlyOnceWith('Transaction saved', { tone: 'success' });
    });

    it('congratulates when the change reaches the goal', async () => {
      const { answerEdit } = await edit('30');
      await answerEdit(
        [{ ...portugal, savedCents: 10_000 }],
        [{ type: 'goalReached', goalId: GOAL_ID, cycleNo: 1 }],
      );
      await congratulation();
      expect(textOf(sheet())).toContain('Urlaub Portugal');
    });

    it('congratulates for the goal that is reached without the withdrawal', async () => {
      const { answerEdit } = await edit('20', withdrawal);
      const reached = { ...portugal, savedCents: 10_000 };
      await answerEdit([car, reached], [{ type: 'goalReached', goalId: GOAL_ID, cycleNo: 1 }], {
        goalId: 'car',
      });
      await congratulation();
      expect(textOf(sheet())).toContain('Urlaub Portugal');
    });

    it('says that a repeating goal starts again', async () => {
      const yearly = { ...portugal, repeatRule: { type: 'yearly' as const } };
      const { answerEdit, toasts } = await edit('90', withdrawal, yearly);
      await answerEdit(
        [{ ...yearly, savedCents: 0, cycleNo: 2 }],
        [{ type: 'cycleRestarted', goalId: GOAL_ID, cycleNo: 2 }],
      );
      expect(toasts).toHaveBeenCalledExactlyOnceWith(
        'Paid out – “Urlaub Portugal” starts again at €0.00',
        { tone: 'success' },
      );
    });

    it('closes when the booking is gone, and the page is read again', async () => {
      const { refresh, answerGoals, outdated, toasts } = await edit('12');
      failWith({ method: 'PATCH', url: URL }, 404, ErrorCode.NOT_FOUND);
      await refresh();
      expect(sheet()).toBeUndefined();
      await answerGoals();
      await answerRefresh(me({}, 'en'));
      expect(outdated()).toBe(1);
      expect(toasts).toHaveBeenCalledExactlyOnceWith(
        'This transaction no longer exists, or you can no longer see it.',
        { tone: 'warning' },
      );
    });
  });

  it('closes and forgets what was entered when the session ends', async () => {
    const { start, refresh } = await create();
    await start('in');
    typeInto(sheet()!, 'amount', '12');
    TestBed.inject(SessionService).endLocally();
    await refresh();
    expect(sheet()).toBeUndefined();
    expect(document.body.querySelector('input[name="amount"]')).toBeNull();
  });

  it('is about the goal of the page', async () => {
    const { start } = await create();
    await start('in');
    const select = sheet()!.querySelector<HTMLSelectElement>('select[name="goal"]');
    expect(textOf(select?.selectedOptions[0])).toBe('Urlaub Portugal');
    expect(GOAL_ID).toBe(portugal.id);
  });

  describe('without a goal (B03 on S01)', () => {
    const chosen = () =>
      textOf(sheet()?.querySelector<HTMLSelectElement>('select[name="goal"]')?.selectedOptions[0]);

    it('lets the user choose the goal', async () => {
      const { start } = await create(null);
      await start('in');
      expect(title()).toBe('Deposit');
      expect(chosen()).toBe('Choose a savings goal');
    });

    it('asks for a goal before it sends anything', async () => {
      const { start, refresh } = await create(null);
      await start('in');
      typeInto(sheet()!, 'amount', '5');
      await refresh();
      click(sheet()!, 'Save deposit');
      await refresh();
      expect(sheet()?.querySelector('select[name="goal"]')?.getAttribute('aria-invalid')).toBe(
        'true',
      );
    });

    it('books into the chosen goal and names it', async () => {
      const { start, save, answer, booked, toasts } = await create(null);
      await start('out');
      expect(title()).toBe('Withdraw');
      choose(sheet()!, 'Savings goal', 'Auto');
      await save('5', 'Save withdrawal');
      await answer([{ ...car, savedCents: 49_500 }], undefined, { type: 'out' });
      expect(sheet()).toBeUndefined();
      expect(booked).toHaveLength(1);
      expect(toasts).toHaveBeenCalledExactlyOnceWith('Withdrawal from “Auto” saved', {
        tone: 'success',
      });
    });
  });
});
