import { TestBed } from '@angular/core/testing';
import {
  type BookingCreateRequest,
  type BookingType,
  type BookingWriteResponse,
  ErrorCode,
  type GoalInfo,
} from '@fintrack/shared';
import { GOAL_ID, NOW, bookingInfo, goalInfo } from '../../../testing/accounts';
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
import { LanguageService } from '../../i18n/language.service';
import { BookingForm, type BookingStart } from './booking-form';

const POST = { method: 'POST', url: `/api/households/${PRIVATE_ID}/bookings` };
const GOALS = `/api/households/${PRIVATE_ID}/goals`;

const portugal = (more: Partial<GoalInfo> = {}) =>
  goalInfo({ savedCents: 8_000, targetCents: 10_000, ...more });
const car = goalInfo({ id: 'car', name: 'Auto', savedCents: 50_000 });

/** `null` leaves the request for the goals waiting. */
interface Options {
  type?: BookingType;
  start?: Partial<BookingStart>;
  goals?: GoalInfo[] | null;
}

describe('B03 and B04 booking form', () => {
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

  async function open({ type = 'in', start = {}, goals = [portugal(), car] }: Options = {}) {
    await startSession({}, me({}, 'en'));
    const fixture = TestBed.createComponent(BookingForm);
    const given: BookingStart = {
      householdId: PRIVATE_ID,
      goal: portugal(),
      amountCents: null,
      ...start,
    };
    fixture.componentRef.setInput('start', given);
    fixture.componentRef.setInput('type', type);
    const booked: BookingWriteResponse[] = [];
    const failed: unknown[] = [];
    fixture.componentInstance.booked.subscribe((answer) => booked.push(answer));
    fixture.componentInstance.failed.subscribe((error) => failed.push(error));
    const root = fixture.nativeElement as HTMLElement;
    document.body.append(root);
    const refresh = async () => {
      await settle();
      await fixture.whenStable();
    };
    await refresh();
    if (goals) http().expectOne(GOALS).flush(goals);
    await refresh();
    const amount = async (text: string) => {
      typeInto(root, 'amount', text);
      await refresh();
    };
    const submit = async () => {
      root.querySelector<HTMLButtonElement>('button[type="submit"]')?.click();
      await refresh();
    };
    return { root, refresh, booked, failed, amount, submit };
  }
  const select = (root: HTMLElement) =>
    root.querySelector<HTMLSelectElement>('select[name="goal"]')!;
  const goalField = (root: HTMLElement) => textOf(select(root).closest('pn-select'));
  const amountField = (root: HTMLElement) => textOf(fieldOf(root, 'amount'));
  const sent = () => {
    const request = http().expectOne(POST);
    return { request, body: request.request.body as BookingCreateRequest };
  };
  const answer = (goal = portugal({ savedCents: 10_500 }), amountCents = 2_500) => ({
    booking: bookingInfo({ amountCents }),
    goals: [goal],
    events: [],
  });

  it('sends a deposit for today with the id of the device', async () => {
    const { root, booked, amount, submit, refresh } = await open();
    await amount('25');
    typeInto(root, 'note', '  Weihnachtsgeld\nvon Oma ');
    expect(button(root, 'Save deposit')).toBeDefined();
    await submit();
    await answerCsrf();
    const { request, body } = sent();
    expect(body).toEqual({
      id: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-7/) as string,
      goalId: GOAL_ID,
      type: 'in',
      amountCents: 2_500,
      bookingDate: '2026-12-15',
      note: 'Weihnachtsgeld\nvon Oma',
    });
    request.flush(answer());
    await refresh();
    expect(booked).toHaveLength(1);
  });

  it('sends a withdrawal from another goal on another day', async () => {
    const { root, amount, submit, refresh } = await open();
    root.querySelectorAll<HTMLButtonElement>('[role="radio"]')[1]?.click();
    choose(root, 'Savings goal', 'Auto');
    click(root, 'Yesterday');
    await amount('500');
    expect(button(root, 'Save withdrawal')).toBeDefined();
    await submit();
    await answerCsrf();
    const { request, body } = sent();
    expect(body).toMatchObject({
      type: 'out',
      goalId: 'car',
      amountCents: 50_000,
      bookingDate: '2026-12-14',
      note: null,
    });
    request.flush(answer(car));
    await refresh();
  });

  describe('says what the booking does', () => {
    it.each<[string, Options, string, string]>([
      ['nothing entered yet', {}, '', '+ €0.00 · Balance afterwards €80.00'],
      ['a deposit', {}, '25', '+ €25.00 · Balance afterwards €105.00'],
      ['a withdrawal', { type: 'out' }, '30', '− €30.00 · Balance afterwards €50.00'],
      ['the last cent', { type: 'out' }, '80', '− €80.00 · Balance afterwards €0.00'],
      ['without a goal', { start: { goal: null } }, '25', '+ €25.00'],
    ])('%s', async (_, options, text, hint) => {
      const { root, amount } = await open(options);
      await amount(text);
      expect(amountField(root)).toContain(hint);
      expect(textOf(root)).not.toContain('starts again');
    });

    it('a payout that ends the cycle of a repeating goal', async () => {
      const goal = portugal({ repeatRule: { type: 'yearly' } });
      const { root, amount } = await open({
        type: 'out',
        start: { goal, amountCents: 8_000 },
        goals: [goal],
      });
      expect(amountField(root)).toContain(
        '− €80.00 · Balance afterwards €0.00. The goal then starts again.',
      );
      await amount('79.99');
      expect(amountField(root)).not.toContain('starts again');
    });

    it('with the saved amount of the list once it has been read', async () => {
      const { root, refresh } = await open({ goals: null });
      expect([...select(root).options].map(textOf)).toContain('Urlaub Portugal');
      expect(amountField(root)).toContain('Balance afterwards €80.00');
      http()
        .expectOne(GOALS)
        .flush([portugal({ savedCents: 9_000 }), car]);
      await refresh();
      expect(amountField(root)).toContain('Balance afterwards €90.00');
      expect([...select(root).options].map(textOf)).toEqual(
        expect.arrayContaining(['Urlaub Portugal', 'Auto']),
      );
    });
  });

  describe('does not send', () => {
    it('a form without an amount, a date and a goal', async () => {
      const { root, submit } = await open({ start: { goal: null } });
      click(root, 'Other date');
      await submit();
      expect(amountField(root)).toContain('Enter an amount.');
      expect(textOf(root.querySelector('pn-date-field'))).toContain('from 2000 up to today');
      expect(goalField(root)).toContain('Fill in this field.');
      expect(focused()).toBe('amount');
      http().expectNone(POST);
    });

    it('a withdrawal of more than is saved', async () => {
      const { root, amount, submit } = await open({ type: 'out' });
      await amount('80.01');
      expect(amountField(root)).toContain('At most €80.00 – that’s how much is saved.');
      blur();
      await submit();
      expect(focused()).toBe('amount');
      http().expectNone(POST);
      await amount('80');
      expect(amountField(root)).not.toContain('At most');
    });

    it('a deposit that the goal cannot hold', async () => {
      const full = portugal({ savedCents: 99_999_999_999 });
      const { root, amount, submit } = await open({ start: { goal: full }, goals: [full] });
      await amount('0.01');
      await submit();
      expect(amountField(root)).toContain('more than a savings goal can hold');
      http().expectNone(POST);
    });

    it('anything offline, and says why', async () => {
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      const { root } = await open();
      const save = button(root, 'Save deposit');
      expect(save?.disabled).toBe(true);
      const hint = root.querySelector(`#${save?.getAttribute('aria-describedby')}`);
      expect(textOf(hint)).toContain('You are offline.');
    });
  });

  describe('after a refusal of the API', () => {
    /** Sends `amount` as `type` and lets the API refuse it at `errors`. */
    async function refused(error: Parameters<typeof field>, at: string, type: BookingType = 'out') {
      const form = await open({ type });
      await form.amount('50');
      await form.submit();
      await answerCsrf();
      blur();
      const { request, body } = sent();
      request.flush(problem(400, ErrorCode.VALIDATION_FAILED, { [at]: field(...error) }), {
        status: 400,
        statusText: 'Error',
      });
      await form.refresh();
      return { ...form, id: body.id };
    }

    it('formats the amount of its error, reads the goals and limits the amount', async () => {
      const { root, amount, refresh, failed } = await refused(
        ['WITHDRAWAL_EXCEEDS_SAVED', { maxCents: 3_000 }],
        'amountCents',
      );
      expect(amountField(root)).toContain('At most €30.00 – that’s how much is saved.');
      expect(focused()).toBe('amount');
      expect(failed).toHaveLength(1);
      http()
        .expectOne(GOALS)
        .flush([portugal({ savedCents: 3_000 })]);
      await refresh();
      await amount('30');
      expect(amountField(root)).toContain('Balance afterwards €0.00');
    });

    it('follows a language switch with the amount', async () => {
      const { root, refresh } = await refused(
        ['WITHDRAWAL_EXCEEDS_SAVED', { maxCents: 3_000 }],
        'amountCents',
      );
      http().expectOne(GOALS).flush([portugal()]);
      TestBed.inject(LanguageService).use('de');
      await refresh();
      expect(amountField(root)).toContain('Höchstens 30,00 € – so viel ist angespart.');
    });

    it('no longer offers a goal that has gone', async () => {
      const { root, refresh } = await refused(['GOAL_UNKNOWN'], 'goalId');
      http().expectOne(GOALS).flush([car]);
      await refresh();
      expect(goalField(root)).toContain('Choose another savings goal.');
      expect([...select(root).options].map(textOf)).not.toContain('Urlaub Portugal');
      choose(root, 'Savings goal', 'Auto');
      await refresh();
      expect(goalField(root)).not.toContain('Choose another savings goal.');
    });

    it('shows an error of the date and of the note at their fields', async () => {
      const { root } = await refused(['DATE_IN_FUTURE'], 'bookingDate');
      expect(textOf(root.querySelector('ft-booking-date-field'))).toContain(
        'Choose a date that isn’t in the future.',
      );
      expect(focused()).toBe('Today');
      expect(root.querySelector('pn-banner')).toBeNull();
    });

    it('takes a new id when the time in it was refused', async () => {
      const { root, submit, refresh, id } = await refused(['CLIENT_ID_OUT_OF_WINDOW'], 'id');
      expect(textOf(root.querySelector('pn-banner'))).toContain('Check the date and time');
      await submit();
      const { request, body } = sent();
      expect(body.id).not.toBe(id);
      request.flush(answer());
      await refresh();
    });
  });

  it('sends the same body again after a lost answer, so nothing is booked twice', async () => {
    const { root, amount, submit, refresh, booked, failed } = await open();
    await amount('20');
    await submit();
    await answerCsrf();
    const first = sent();
    first.request.error(new ProgressEvent('error'));
    await refresh();
    expect(textOf(root.querySelector('pn-banner'))).toContain('Not saved');
    expect(failed).toHaveLength(1);
    expect(focused()).toBe('Save deposit');
    await submit();
    const second = sent();
    expect(second.body).toEqual(first.body);
    // The first one was booked: 200 without events. The goal says what it did.
    second.request.flush(answer(portugal({ savedCents: 10_000 }), 2_000));
    await refresh();
    expect(booked[0]?.events).toEqual([{ type: 'goalReached', goalId: GOAL_ID, cycleNo: 1 }]);
  });

  it('says that it may be booked already when the form was changed after a lost answer', async () => {
    const { root, amount, submit, refresh } = await open();
    await amount('20');
    await submit();
    await answerCsrf();
    const first = sent();
    first.request.error(new ProgressEvent('error'));
    await refresh();
    await amount('30');
    await submit();
    const second = http().expectOne(POST);
    expect((second.request.body as BookingCreateRequest).id).toBe(first.body.id);
    second.flush(problem(409, ErrorCode.ID_CONFLICT), { status: 409, statusText: 'Error' });
    await refresh();
    http()
      .expectOne(GOALS)
      .flush([portugal({ savedCents: 10_000 })]);
    await refresh();
    expect(textOf(root.querySelector('pn-banner'))).toContain('This may already be saved.');
  });

  it('sends one booking for two taps', async () => {
    const { amount, root, refresh } = await open();
    await amount('20');
    click(root, 'Save deposit');
    click(root, 'Save deposit');
    await answerCsrf();
    sent().request.flush(answer());
    await refresh();
  });
});
