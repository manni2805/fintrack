import { TestBed } from '@angular/core/testing';
import {
  COUNT_BELOW_EXECUTED,
  ErrorCode,
  type GoalInfo,
  type RateInfo,
  type RateWriteResponse,
} from '@fintrack/shared';
import { NOW } from '../../../testing/accounts';
import { rateInfo } from '../../../testing/goals';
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
  provideTestApp,
  settle,
  startSession,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { CLOCK } from '../../core/clock';
import { RateForm } from './rate-form';

const PATCH = { method: 'PATCH', url: `/api/rates/${rateInfo().id}` };
const SAVE = 'Save changes';

describe('B07 form of a savings rate to edit', () => {
  withoutLoadingStates();
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [...provideTestApp(), { provide: CLOCK, useValue: () => NOW }],
    }),
  );
  afterEach(() => http().verify());

  async function edit(rate: RateInfo = rateInfo(), goal: GoalInfo = insurance()) {
    await startSession({}, me({}, 'en'));
    const fixture = TestBed.createComponent(RateForm);
    fixture.componentRef.setInput('start', { goal, rate });
    const saved: RateWriteResponse[] = [];
    fixture.componentInstance.saved.subscribe((answer) => saved.push(answer));
    const root = fixture.nativeElement as HTMLElement;
    const refresh = async () => {
      await settle();
      await fixture.whenStable();
    };
    await refresh();
    return {
      root,
      saved,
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
        click(root, SAVE);
        await refresh();
      },
    };
  }
  const value = (root: HTMLElement, name: string) =>
    root.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.value;
  const preview = (root: HTMLElement) =>
    textOf(root.querySelector('.ft-rate-preview')).replace(/\s/g, ' ');

  it('shows the rate and how much it has booked', async () => {
    const { root } = await edit(rateInfo({ endRule: { type: 'count', count: 24 } }));
    expect(value(root, 'amount')).toBe('45.00');
    expect(textOf(root.querySelector('select')?.selectedOptions[0])).toBe('Monthly');
    expect(value(root, 'startDate')).toBe('2026-01-28');
    expect(value(root, 'endCount')).toBe('24');
    expect(textOf(root)).toContain(
      '11 deposits booked so far. All dates follow from the first deposit.',
    );
    expect(preview(root)).toBe(
      'Adds €45.00 monthly from 28 December until 24 deposits are booked.',
    );
    expect(button(root, SAVE)?.disabled).toBe(true);
  });

  it('sends only what has changed, and keeps a first deposit in the past', async () => {
    const { root, type, save, saved, refresh } = await edit();
    await type('amount', '50');
    await save();
    await answerCsrf();
    const request = http().expectOne(PATCH);
    expect(request.request.body).toEqual({ amountCents: 5_000 });
    request.flush(rateAnswer({ amountCents: 5_000 }));
    await refresh();
    expect(saved).toHaveLength(1);
    expect(fieldText(root, 'startDate')).not.toContain('Choose today');
  });

  it('has nothing to save once a change is taken back', async () => {
    const { root, pick, refresh } = await edit();
    await pick('Never');
    choose(root, 'Rhythm', 'Custom');
    await refresh();
    expect(button(root, SAVE)?.disabled).toBe(false);
    await pick('When the goal is reached');
    choose(root, 'Rhythm', 'Monthly');
    await refresh();
    expect(button(root, SAVE)?.disabled).toBe(true);
  });

  it('refuses another date in the past', async () => {
    const { root, type, save } = await edit();
    await type('startDate', '2026-02-28');
    await save();
    expect(fieldText(root, 'startDate')).toContain('Choose today or a later day.');
    expect(focused()).toBe('startDate');
  });

  describe('says before saving that the change ends the rate', () => {
    const warning = (root: HTMLElement) => textOf(root.querySelector('pn-banner[tone="warning"]'));

    it.each([
      ['After a number of deposits', 'endCount', '11'],
      ['On a date', 'endDate', '2026-12-14'],
    ])('%s', async (choice, name, text) => {
      const { root, pick, type } = await edit();
      expect(warning(root)).toBe('');
      await pick(choice);
      await type(name, text);
      expect(warning(root)).toBe('This change ends the savings rate.');
      // In view with the button, also while the sheet is scrolled.
      expect(root.querySelector('.pn-sheet-actions pn-banner[tone="warning"]')).not.toBeNull();
      const submit = root.querySelector('button[type="submit"]');
      expect(root.querySelector('.ft-rate-preview')?.id).toBe(
        submit?.getAttribute('aria-describedby'),
      );
    });
  });

  it('asks for at least as many deposits as are booked', async () => {
    const { root, pick, type, save } = await edit();
    await pick('After a number of deposits');
    await type('endCount', '10');
    await save();
    expect(fieldText(root, 'endCount')).toContain('11 deposits have already been booked.');
  });

  it('shows how many are booked when another one came meanwhile', async () => {
    const { root, pick, type, save, refresh } = await edit();
    await pick('After a number of deposits');
    await type('endCount', '11');
    await save();
    await answerCsrf();
    const errors = { 'endRule.count': field(COUNT_BELOW_EXECUTED, { executedCount: 12 }) };
    failWith(PATCH, 400, ErrorCode.VALIDATION_FAILED, { errors });
    await refresh();
    expect(fieldText(root, 'endCount')).toContain('12 deposits have already been booked.');
    expect(focused()).toBe('endCount');
  });

  it('says that the rate has ended meanwhile', async () => {
    const { root, type, save, refresh } = await edit();
    await type('amount', '50');
    await save();
    await answerCsrf();
    failWith(PATCH, 409, ErrorCode.RATE_ENDED);
    await refresh();
    expect(textOf(root.querySelector('pn-banner[tone="danger"]'))).toContain(
      'This savings rate has ended and can’t be changed anymore.',
    );
  });

  it('sends a field again that a lost answer may have changed', async () => {
    const { type, save, refresh } = await edit();
    await type('amount', '50');
    await save();
    await answerCsrf();
    http().expectOne(PATCH).error(new ProgressEvent('error'));
    await refresh();
    await type('amount', '45');
    await save();
    const second = http().expectOne(PATCH);
    expect(second.request.body).toEqual({ amountCents: 4_500 });
    second.flush(rateAnswer());
  });
});
