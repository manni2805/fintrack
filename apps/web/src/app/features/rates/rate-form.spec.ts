import { TestBed } from '@angular/core/testing';
import {
  CLIENT_ID_OUT_OF_WINDOW,
  DATE_IN_PAST,
  END_BEFORE_START,
  ErrorCode,
  GOAL_UNKNOWN,
  type GoalInfo,
  type RateCreateRequest,
  type RateWriteResponse,
} from '@fintrack/shared';
import { GOAL_ID, NOW } from '../../../testing/accounts';
import { sharedSummary, withHouseholds } from '../../../testing/households';
import { withoutLoadingStates } from '../../../testing/loading-states';
import { fieldText, insurance, pick, rateAnswer } from '../../../testing/rates';
import {
  answerCsrf,
  button,
  choose,
  click,
  failWith,
  field,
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
import { RateForm } from './rate-form';

const POST = { method: 'POST', url: `/api/goals/${GOAL_ID}/rates` };
const ADD = 'Add savings rate';

describe('B06 form of a new savings rate', () => {
  withoutLoadingStates();
  let now = NOW;
  beforeEach(() => {
    now = NOW;
    TestBed.configureTestingModule({
      providers: [...provideTestApp(), { provide: CLOCK, useValue: () => now }],
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
  });

  async function create(goal: GoalInfo = insurance(), user = me({}, 'en')) {
    await startSession({}, user);
    const fixture = TestBed.createComponent(RateForm);
    fixture.componentRef.setInput('start', { goal });
    const saved: RateWriteResponse[] = [];
    const failed: unknown[] = [];
    fixture.componentInstance.saved.subscribe((answer) => saved.push(answer));
    fixture.componentInstance.failed.subscribe((error) => failed.push(error));
    const root = fixture.nativeElement as HTMLElement;
    const refresh = async () => {
      await settle();
      await fixture.whenStable();
    };
    await refresh();
    return {
      root,
      saved,
      failed,
      refresh,
      type: async (name: string, text: string) => {
        typeInto(root, name, text);
        await refresh();
      },
      pick: async (label: string) => {
        pick(root, label);
        await refresh();
      },
      save: async () => {
        click(root, ADD);
        await refresh();
      },
      /** The body that is on its way; `csrf` for the first write only. */
      sent: async (csrf = true) => {
        if (csrf) await answerCsrf();
        return http().expectOne(POST);
      },
    };
  }
  const value = (root: HTMLElement, name: string) =>
    root.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.value;
  const preview = (root: HTMLElement) =>
    textOf(root.querySelector('.ft-rate-preview')).replace(/\s/g, ' ');
  const banner = (root: HTMLElement) => textOf(root.querySelector('pn-banner[tone="danger"]'));

  it('names the goal and starts monthly, today, without an end', async () => {
    const { root } = await create();
    expect(textOf(root)).toContain(
      'For “Kfz-Versicherung”. Deposits are booked automatically on the due date.',
    );
    expect(value(root, 'amount')).toBe('');
    expect(textOf(root.querySelector('select')?.selectedOptions[0])).toBe('Monthly');
    expect(value(root, 'startDate')).toBe('2026-12-15');
    expect(root.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.value).toBe(
      'never',
    );
    expect(preview(root)).toBe('');
  });

  it('starts with the day of the household and says which one counts', async () => {
    now = new Date('2026-12-15T18:00:00.000Z');
    const tokyo = withHouseholds(me({}, 'en'), [sharedSummary({ timeZone: 'Asia/Tokyo' })]);
    const { root } = await create(insurance(), tokyo);
    expect(value(root, 'startDate')).toBe('2026-12-16');
    expect(root.querySelector('input[name="startDate"]')?.getAttribute('min')).toBe('2026-12-16');
    expect(textOf(root)).toContain('The household’s day counts: in Tokyo, today is 16 December.');
  });

  it('starts with the day in Berlin, not with the one of the device', async () => {
    now = new Date('2026-12-15T23:30:00.000Z');
    const { root } = await create();
    expect(value(root, 'startDate')).toBe('2026-12-16');
    expect(root.querySelector('input[name="startDate"]')?.getAttribute('min')).toBe('2026-12-16');
  });

  it('says what will happen, and names that as the description of the button', async () => {
    const { root, type, pick } = await create();
    await type('amount', '45');
    expect(preview(root)).toBe(
      'The first deposit is booked at once. Adds €45.00 monthly from 15 January 2027 until you end the savings rate.',
    );
    await type('startDate', '2026-12-28');
    await pick('When the goal is reached');
    expect(preview(root)).toBe('Adds €45.00 monthly from 28 December until €520.00 is saved.');
    const described = root.querySelector('button[type="submit"]')?.getAttribute('aria-describedby');
    expect(root.querySelector('.ft-rate-preview')?.id).toBe(described);
    await type('startDate', '2026-12-01');
    expect(preview(root)).toBe('');
  });

  it('sends the rate and hands the answer on', async () => {
    const { root, type, pick, save, sent, saved, refresh } = await create();
    await type('amount', '45');
    choose(root, 'Rhythm', 'Custom');
    await refresh();
    await type('every', '2');
    choose(root, 'Unit', 'Weeks');
    await type('startDate', '2026-12-28');
    await pick('After a number of deposits');
    await type('endCount', '12');
    await save();
    const request = await sent();
    expect(request.request.body).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/) as string,
      amountCents: 4_500,
      rhythm: { type: 'custom', every: 2, unit: 'week' },
      startDate: '2026-12-28',
      endRule: { type: 'count', count: 12 },
    });
    request.flush(rateAnswer());
    await refresh();
    expect(saved).toHaveLength(1);
  });

  describe('asks for what is missing before it sends anything', () => {
    it('the amount', async () => {
      const { root, save } = await create();
      await save();
      expect(fieldText(root, 'amount')).toContain('Enter an amount');
      expect(focused()).toBe('amount');
    });

    it.each(['', '2026-12-14'])('a first deposit today or later, not “%s”', async (date) => {
      const { root, type, save } = await create();
      await type('amount', '45');
      await type('startDate', date);
      await save();
      expect(fieldText(root, 'startDate')).toContain('Choose today or a later day.');
      expect(focused()).toBe('startDate');
      await type('startDate', '2026-12-16');
      expect(fieldText(root, 'startDate')).not.toContain('Choose today');
    });

    it('the number of the rhythm', async () => {
      const { root, type, save, refresh } = await create();
      await type('amount', '45');
      choose(root, 'Rhythm', 'Custom');
      await refresh();
      await type('every', '0');
      await save();
      expect(fieldText(root, 'every')).toContain('Enter a whole number from 1 to 999.');
    });

    it.each(['', '2026-12-14'])('an end that is not before the start, not “%s”', async (date) => {
      const { root, type, pick, save } = await create();
      await type('amount', '45');
      await pick('On a date');
      await type('endDate', date);
      await save();
      expect(fieldText(root, 'endDate')).toContain('isn’t before the first deposit');
      expect(focused()).toBe('endDate');
    });

    it.each(['', '0', '1000'])('a number of deposits from 1 to 999, not “%s”', async (text) => {
      const { root, type, pick, save } = await create();
      await type('amount', '45');
      await pick('After a number of deposits');
      await type('endCount', text);
      await save();
      expect(fieldText(root, 'endCount')).toContain('Enter a whole number from 1 to 999.');
    });
  });

  describe('after an answer that says no', () => {
    async function refused(code: string, errors = {}) {
      const form = await create();
      await form.type('amount', '45');
      await form.pick('On a date');
      await form.type('endDate', '2027-03-01');
      await form.save();
      await answerCsrf();
      failWith(POST, errors ? 400 : 409, code as ErrorCode, { errors });
      await form.refresh();
      return form;
    }

    it.each([
      ['startDate', DATE_IN_PAST, 'startDate', 'Choose today or a later day.'],
      ['endRule.date', END_BEFORE_START, 'endDate', 'isn’t before the first deposit'],
      ['rhythm.every', 'MAX', 'repeat', 'Check this entry.'],
      ['amountCents', 'MAX', 'amount', 'Check this entry.'],
    ])('shows an error of %s at its field', async (path, code, name, text) => {
      const { root, failed } = await refused(ErrorCode.VALIDATION_FAILED, { [path]: field(code) });
      expect(fieldText(root, name)).toContain(text);
      expect(focused()).toBe(name);
      expect(banner(root)).toBe('');
      expect(failed).toHaveLength(1);
    });

    it('shows any other field error above the button', async () => {
      const errors = { somethingElse: field(GOAL_UNKNOWN) };
      const { root } = await refused(ErrorCode.VALIDATION_FAILED, errors);
      expect(banner(root)).toContain('Not saved');
      expect(focused()).toBe(ADD);
    });

    it('says that the goal has enough rates', async () => {
      const { root, type, save, sent, refresh } = await create();
      await type('amount', '45');
      await save();
      (await sent()).flush(
        { ...problem(409, ErrorCode.RATE_LIMIT_REACHED), params: { limit: 10 } },
        { status: 409, statusText: 'Conflict' },
      );
      await refresh();
      expect(banner(root)).toContain('at most 10 active savings rates');
      expect(value(root, 'amount')).toBe('45');
    });
  });

  describe('never creates a second rate', () => {
    async function firstTry() {
      const form = await create();
      await form.type('amount', '45');
      await form.save();
      const request = await form.sent();
      return { ...form, request, first: request.request.body as RateCreateRequest };
    }

    it('sends the same id again after a lost answer', async () => {
      const { root, request, first, save, sent, saved, refresh } = await firstTry();
      request.error(new ProgressEvent('error'));
      await refresh();
      expect(banner(root)).toContain('Not saved');
      await save();
      const second = await sent(false);
      expect(second.request.body).toEqual(first);
      second.flush(rateAnswer());
      await refresh();
      expect(saved).toHaveLength(1);
    });

    it('says that it may be stored when other values meet the same id', async () => {
      const { root, request, first, type, save, sent, refresh } = await firstTry();
      request.error(new ProgressEvent('error'));
      await refresh();
      await type('amount', '50');
      await save();
      const second = await sent(false);
      expect((second.request.body as RateCreateRequest).id).toBe(first.id);
      second.flush(problem(409, ErrorCode.ID_CONFLICT), { status: 409, statusText: 'Conflict' });
      await refresh();
      expect(banner(root)).toContain('This may already be saved.');
    });

    it('takes a new id only when the server has refused the time in it', async () => {
      const { root, request, first, save, sent, refresh } = await firstTry();
      const errors = { id: field(CLIENT_ID_OUT_OF_WINDOW) };
      request.flush(problem(400, ErrorCode.VALIDATION_FAILED, errors), {
        status: 400,
        statusText: 'Bad Request',
      });
      await refresh();
      expect(banner(root)).toContain('Check the date and time on your device');
      await save();
      const second = await sent(false);
      expect((second.request.body as RateCreateRequest).id).not.toBe(first.id);
      second.flush(rateAnswer());
    });

    it('sends nothing while a try is on its way, or offline', async () => {
      const { root, request, refresh } = await firstTry();
      root.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }));
      await refresh();
      request.error(new ProgressEvent('error'));
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
      await refresh();
      expect(textOf(root.querySelector('.pn-sheet-actions'))).toContain('You are offline');
      expect(button(root, ADD)?.disabled).toBe(true);
      root.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }));
      await refresh();
    });
  });
});
