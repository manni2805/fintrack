import { TestBed } from '@angular/core/testing';
import {
  type BookingInfo,
  type BookingWriteResponse,
  ErrorCode,
  type GoalInfo,
  MAX_SAVED_CENTS,
} from '@fintrack/shared';
import { GOAL_ID, NOW, bookingInfo, goalInfo } from '../../../testing/accounts';
import { rateInfo } from '../../../testing/goals';
import { PRIVATE_ID } from '../../../testing/households';
import { withoutLoadingStates } from '../../../testing/loading-states';
import {
  answerCsrf,
  blur,
  button,
  choose,
  click,
  field,
  fieldOf,
  focused,
  http,
  me,
  problem,
  provideTestApp,
  settle,
  startSession,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { CLOCK } from '../../core/clock';
import { BookingForm, type BookingStart } from './booking-form';

const GOALS = `/api/households/${PRIVATE_ID}/goals`;
/** €50.00 into “Urlaub Portugal” on 1 December. */
const deposit = bookingInfo({ amountCents: 5_000, bookingDate: '2026-12-01', note: 'Bonus' });
const URL = `/api/bookings/${deposit.id}`;
const portugal = (more: Partial<GoalInfo> = {}) =>
  goalInfo({ savedCents: 8_000, targetCents: 10_000, ...more });
const car = (more: Partial<GoalInfo> = {}) =>
  goalInfo({ id: 'car', name: 'Auto', savedCents: 50_000, ...more });

describe('B05 booking form', () => {
  withoutLoadingStates();
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [...provideTestApp(), { provide: CLOCK, useValue: () => NOW }],
    }),
  );
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
  });

  /** Answers what the form reads: the goals, and the booking in case somebody changed it. */
  const answerReads = (goals: GoalInfo[], booking: BookingInfo) => {
    http().expectOne(GOALS).flush(goals);
    http().expectOne({ method: 'GET', url: URL }).flush(booking);
  };

  async function edit(
    booking: BookingInfo = deposit,
    goals: GoalInfo[] = [portugal(), car()],
    start: Partial<BookingStart> = {},
  ) {
    await startSession({}, me({}, 'en'));
    const fixture = TestBed.createComponent(BookingForm);
    const goal = goals.find(({ id }) => id === booking.goalId) ?? null;
    fixture.componentRef.setInput('start', {
      householdId: PRIVATE_ID,
      goal,
      amountCents: booking.amountCents,
      booking,
      ...start,
    } satisfies BookingStart);
    fixture.componentRef.setInput('type', booking.type);
    const booked: BookingWriteResponse[] = [];
    fixture.componentInstance.booked.subscribe((answer) => booked.push(answer));
    const root = fixture.nativeElement as HTMLElement;
    document.body.append(root);
    const refresh = async () => {
      await settle();
      await fixture.whenStable();
    };
    await refresh();
    answerReads(goals, booking);
    await refresh();
    return {
      root,
      booked,
      refresh,
      amount: async (text: string) => {
        typeInto(root, 'amount', text);
        await refresh();
      },
      note: async (text: string) => {
        typeInto(root, 'note', text);
        await refresh();
      },
      type: async (index: 0 | 1) => {
        root.querySelectorAll<HTMLButtonElement>('[role="radio"]')[index]?.click();
        await refresh();
      },
      submit: async () => {
        root.querySelector<HTMLButtonElement>('button[type="submit"]')?.click();
        await refresh();
      },
    };
  }
  const save = (root: ParentNode) => button(root, 'Save changes');
  const amountField = (root: HTMLElement) => textOf(fieldOf(root, 'amount'));
  const goalField = (root: HTMLElement) =>
    textOf(root.querySelector('select[name="goal"]')!.closest('pn-select'));
  const patch = () => http().expectOne({ method: 'PATCH', url: URL });
  const answer = (booking: Partial<BookingInfo> = {}, goals = [portugal()]) => ({
    booking: { ...deposit, ...booking },
    goals,
    events: [],
  });

  it('starts with the booking and has nothing to save', async () => {
    const { root, submit } = await edit();
    const value = (name: string) =>
      root.querySelector<HTMLInputElement>(`:is(input, textarea)[name="${name}"]`)?.value;
    expect([value('amount'), value('bookingDate'), value('note')]).toEqual([
      '50.00',
      '2026-12-01',
      'Bonus',
    ]);
    expect(goalField(root)).toContain('Urlaub Portugal');
    expect(amountField(root)).toContain('+ €50.00 · Balance afterwards €80.00');
    expect(save(root)?.disabled).toBe(true);
    expect(root.querySelector('pn-banner')).toBeNull();
    await submit();
    http().expectNone({ method: 'PATCH', url: URL });
  });

  it('is back to nothing to save when the old values are entered again', async () => {
    const { root, note } = await edit();
    await note('Other');
    expect(save(root)?.disabled).toBe(false);
    await note(' Bonus ');
    expect(save(root)?.disabled).toBe(true);
  });

  it.each<[string, (root: HTMLElement) => void, object]>([
    ['the amount', (root) => typeInto(root, 'amount', '60'), { amountCents: 6_000 }],
    ['the date', (root) => click(root, 'Yesterday'), { bookingDate: '2026-12-14' }],
    ['the goal', (root) => choose(root, 'Savings goal', 'Auto'), { goalId: 'car' }],
    ['a note that is removed', (root) => typeInto(root, 'note', ' '), { note: null }],
  ])('sends only what has changed: %s', async (_, change, body) => {
    const { root, submit, refresh, booked } = await edit();
    change(root);
    await refresh();
    await submit();
    await answerCsrf();
    const request = patch();
    expect(request.request.body).toEqual(body);
    request.flush(answer(body));
    await refresh();
    expect(booked).toHaveLength(1);
  });

  describe('takes the booking itself into account', () => {
    const payout = { ...deposit, type: 'out' as const };

    it('in the balance afterwards', async () => {
      const { root, amount, type } = await edit();
      await amount('60');
      expect(amountField(root)).toContain('+ €60.00 · Balance afterwards €90.00');
      await type(1);
      await amount('30');
      expect(amountField(root)).toContain('− €30.00 · Balance afterwards €0.00');
    });

    it('in the balance of the goal it moves to', async () => {
      const { root, refresh } = await edit();
      choose(root, 'Savings goal', 'Auto');
      await refresh();
      expect(amountField(root)).toContain('Balance afterwards €550.00');
    });

    it('in what can be withdrawn', async () => {
      const { root, amount, submit } = await edit(payout);
      await amount('130');
      expect(amountField(root)).toContain('Balance afterwards €0.00');
      await amount('130.01');
      expect(amountField(root)).toContain('At most €130.00');
      blur();
      await submit();
      expect(focused()).toBe('amount');
    });

    it('in what has to stay of a deposit', async () => {
      const { root, amount, submit } = await edit(deposit, [portugal({ savedCents: 1_000 })]);
      await amount('39.99');
      expect(amountField(root)).toContain('At least €40.00 of this deposit must stay.');
      await submit();
      await amount('40');
      expect(amountField(root)).toContain('Balance afterwards €0.00');
    });

    it('when the goal cannot do without it', async () => {
      const { root, refresh, submit } = await edit(deposit, [
        portugal({ savedCents: 1_000 }),
        car(),
      ]);
      choose(root, 'Savings goal', 'Auto');
      await refresh();
      expect(goalField(root)).toContain('At least €40.00 of this deposit must stay.');
      blur();
      await submit();
      expect(focused()).toBe('goal');
      choose(root, 'Savings goal', 'Urlaub Portugal');
      await refresh();
      expect(goalField(root)).not.toContain('At least');
    });

    it('when the goal could not hold its money without the withdrawal', async () => {
      const full = portugal({ savedCents: MAX_SAVED_CENTS });
      const { root, refresh } = await edit(payout, [full, car()]);
      choose(root, 'Savings goal', 'Auto');
      await refresh();
      expect(goalField(root)).toContain('more than a savings goal can hold');
    });

    it('and says when the change ends the cycle', async () => {
      const yearly = portugal({ savedCents: 1_000, repeatRule: { type: 'yearly' } });
      const { root, amount } = await edit(payout, [yearly]);
      await amount('60');
      expect(amountField(root)).toContain('Balance afterwards €0.00. The goal then starts again.');
    });

    it('as somebody else has changed it meanwhile', async () => {
      const { root, refresh } = await edit();
      typeInto(root, 'amount', '60');
      await refresh();
      click(root, 'Save changes');
      await answerCsrf();
      patch().flush(
        problem(400, ErrorCode.VALIDATION_FAILED, {
          amountCents: field('DEPOSIT_ALREADY_WITHDRAWN', { minCents: 7_000 }),
        }),
        { status: 400, statusText: 'Error' },
      );
      await refresh();
      expect(amountField(root)).toContain('At least €70.00 of this deposit must stay.');
      answerReads([portugal({ savedCents: 2_000 })], { ...deposit, amountCents: 9_000 });
      await refresh();
      typeInto(root, 'amount', '70');
      await refresh();
      expect(amountField(root)).toContain('Balance afterwards €0.00');
    });
  });

  describe('of a completed cycle', () => {
    const next = portugal({ cycleNo: 2, repeatRule: { type: 'yearly' }, savedCents: 0 });
    const locked = 'can’t be changed because this cycle is completed';

    it('shows type, amount and goal, and why they stay; date and note can change', async () => {
      const { root, note, submit, refresh } = await edit(deposit, [next, car()]);
      expect(root.querySelector('[name="amount"], [name="goal"], [role="radio"]')).toBeNull();
      const list = textOf(root.querySelector('pn-list'));
      for (const text of ['Deposit', '+ €50.00', 'Urlaub Portugal', locked]) {
        expect(list).toContain(text);
      }
      await note('Other');
      click(root, 'Today');
      await refresh();
      await submit();
      await answerCsrf();
      const request = patch();
      expect(request.request.body).toEqual({ bookingDate: '2026-12-15', note: 'Other' });
      request.flush(answer());
      await refresh();
    });

    it('also when it was completed while the form was open', async () => {
      const { root, amount, note, submit, refresh } = await edit();
      await amount('60');
      await note('Other');
      await submit();
      await answerCsrf();
      patch().flush(problem(409, ErrorCode.CYCLE_COMPLETED), {
        status: 409,
        statusText: 'Error',
      });
      await refresh();
      expect(textOf(root.querySelector('pn-banner'))).toContain('This cycle is completed.');
      answerReads([next], deposit);
      await refresh();
      const list = textOf(root.querySelector('pn-list'));
      expect(list).toContain('+ €50.00');
      expect(list).toContain(locked);
      await submit();
      const request = patch();
      expect(request.request.body).toEqual({ note: 'Other' });
      request.flush(answer());
      await refresh();
    });
  });

  describe('of a savings rate', () => {
    const booking = { ...deposit, source: 'rate' as const, rateId: rateInfo().id };
    const banner = (root: ParentNode) => textOf(root.querySelector('pn-banner'));

    it('says that the rate stays as it is', async () => {
      const { root } = await edit(booking, undefined, { rate: rateInfo() });
      expect(banner(root)).toContain('From savings rate €45.00 monthly');
      expect(banner(root)).toContain('The savings rate stays unchanged.');
    });

    it('says so without naming a rate that is not known', async () => {
      const { root } = await edit(booking);
      expect(banner(root)).toContain('From a savings rate');
    });

    it('shows at the date that the rate has booked on that day already', async () => {
      const { root, refresh, submit } = await edit(booking);
      click(root, 'Yesterday');
      await refresh();
      await submit();
      await answerCsrf();
      patch().flush(
        problem(400, ErrorCode.VALIDATION_FAILED, { bookingDate: field('RATE_DATE_TAKEN') }),
        { status: 400, statusText: 'Error' },
      );
      await refresh();
      expect(textOf(root.querySelector('ft-booking-date-field'))).toContain(
        'The savings rate already has a booking on this day.',
      );
    });
  });

  describe('after a lost answer', () => {
    /** Raises the amount to €70.00; the answer does not arrive. */
    async function lost() {
      const form = await edit();
      await form.amount('70');
      await form.submit();
      await answerCsrf();
      patch().error(new ProgressEvent('error'));
      await form.refresh();
      expect(textOf(form.root.querySelector('pn-banner'))).toContain('Not saved');
      return form;
    }

    it('sends the same again and works out what it did', async () => {
      const { submit, refresh, booked } = await lost();
      await submit();
      const request = patch();
      expect(request.request.body).toEqual({ amountCents: 7_000 });
      request.flush(answer({ amountCents: 7_000 }, [portugal({ savedCents: 10_000 })]));
      await refresh();
      expect(booked[0]?.events).toEqual([{ type: 'goalReached', goalId: GOAL_ID, cycleNo: 1 }]);
    });

    it('also sends the old amount again, which may no longer be the stored one', async () => {
      const { root, amount, submit, refresh } = await lost();
      await amount('50');
      expect(save(root)?.disabled).toBe(false);
      await submit();
      const request = patch();
      expect(request.request.body).toEqual({ amountCents: 5_000 });
      request.flush(answer());
      await refresh();
    });
  });
});
