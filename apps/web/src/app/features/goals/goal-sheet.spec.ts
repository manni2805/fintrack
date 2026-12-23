import { TestBed } from '@angular/core/testing';
import {
  ErrorCode,
  type GoalCreateRequest,
  type GoalInfo,
  type GoalUpdateRequest,
} from '@fintrack/shared';
import {
  CASH_ID,
  GOAL_ID,
  NOW,
  SAVINGS_ID,
  accountInfo,
  goalInfo,
  outdatedCash,
} from '../../../testing/accounts';
import { PRIVATE_ID, answerRefresh, openSheet } from '../../../testing/households';
import { withoutLoadingStates } from '../../../testing/loading-states';
import {
  answerCsrf,
  blur,
  button,
  choose,
  click,
  failWith,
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
import { AccountsService } from '../../core/accounts/accounts.service';
import { CLOCK } from '../../core/clock';
import { GoalSheet, type GoalSheetData } from './goal-sheet';

const POST = { method: 'POST', url: `/api/households/${PRIVATE_ID}/goals` };
const LIST = `/api/households/${PRIVATE_ID}/goals`;

describe('B01 and B02 savings goal sheet', () => {
  withoutLoadingStates();
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [
        ...provideTestApp({ accounts: 'backend' }),
        { provide: CLOCK, useValue: () => NOW },
      ],
    }),
  );
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
    document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove());
  });

  async function open(data: GoalSheetData, accounts = [accountInfo(), outdatedCash()]) {
    await startSession({}, me({}, 'en'));
    const loading = TestBed.inject(AccountsService).load();
    http().expectOne(`/api/households/${PRIVATE_ID}/accounts`).flush(accounts);
    await loading;
    return openSheet<GoalInfo | 'gone'>(GoalSheet, data);
  }
  const selectOf = (sheet: HTMLElement, name: string) =>
    sheet.querySelector<HTMLSelectElement>(`select[name="${name}"]`)!;
  const errorOf = (sheet: HTMLElement, name: string) =>
    textOf(selectOf(sheet, name).closest('pn-select'));

  describe('creating a goal', () => {
    const create = (accounts?: Parameters<typeof open>[1]) =>
      open({ householdId: PRIVATE_ID }, accounts);
    /** The body of the request that is waiting for an answer. */
    const sent = () => {
      const request = http().expectOne(POST);
      return { request, body: request.request.body as GoalCreateRequest };
    };
    const fill = (sheet: HTMLElement) => {
      typeInto(sheet, 'name', ' Urlaub Portugal ');
      typeInto(sheet, 'target', '2,400');
      choose(sheet, 'Account', 'Tagesgeld Urlaub');
    };

    it('needs a name, an amount and an account', async () => {
      const { sheet, refresh } = await create();
      click(sheet, 'Create savings goal');
      await refresh();
      expect(textOf(fieldOf(sheet, 'name'))).toContain('Fill in this field.');
      expect(textOf(fieldOf(sheet, 'target'))).toContain('Enter an amount.');
      expect(errorOf(sheet, 'account')).toContain('Fill in this field.');
      http().expectNone(POST);
    });

    it('sends the goal with the id of the device', async () => {
      const { sheet, refresh, ref } = await create();
      fill(sheet);
      sheet.querySelector<HTMLButtonElement>('button[aria-label="Plane"]')?.click();
      click(sheet, '3 months');
      choose(sheet, 'Repeat', 'Yearly');
      await refresh();
      click(sheet, 'Create savings goal');
      await answerCsrf();
      const { request, body } = sent();
      expect(body).toEqual({
        id: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-7/) as string,
        name: 'Urlaub Portugal',
        icon: 'plane',
        targetCents: 240_000,
        accountId: SAVINGS_ID,
        dueDate: '2027-03-15',
        repeatRule: { type: 'yearly' },
      });
      request.flush(goalInfo());
      await refresh();
      expect(await ref.closed).toMatchObject({ name: 'Urlaub Portugal' });
    });

    it('has an icon, no target date and no repeat at first, and takes the only account', async () => {
      const { sheet, refresh } = await create([outdatedCash()]);
      typeInto(sheet, 'name', 'Notgroschen');
      typeInto(sheet, 'target', '0.01');
      click(sheet, 'Create savings goal');
      await answerCsrf();
      const { request, body } = sent();
      expect(body).toMatchObject({
        icon: 'target',
        accountId: CASH_ID,
        targetCents: 1,
        dueDate: null,
        repeatRule: { type: 'none' },
      });
      request.flush(goalInfo());
      await refresh();
    });

    it('does not send a missing date or a rhythm it cannot read', async () => {
      const { sheet, refresh } = await create();
      fill(sheet);
      click(sheet, 'Choose date');
      choose(sheet, 'Repeat', 'Custom');
      await refresh();
      typeInto(sheet, 'every', '0');
      click(sheet, 'Create savings goal');
      await refresh();
      expect(textOf(sheet.querySelector('pn-date-field'))).toContain('Choose a date');
      expect(textOf(fieldOf(sheet, 'every'))).toContain('from 1 to 999');
      http().expectNone(POST);
    });

    it('shows the errors of the API at their fields', async () => {
      const { sheet, refresh } = await create();
      fill(sheet);
      click(sheet, 'Create savings goal');
      await answerCsrf();
      failWith(POST, 400, ErrorCode.VALIDATION_FAILED, {
        errors: {
          name: field('GOAL_NAME_TAKEN'),
          accountId: field('ACCOUNT_UNKNOWN'),
          'repeatRule.type': field('IS_IN'),
        },
      });
      await settle();
      // The account has gone meanwhile, so the accounts to choose from are read again.
      http().expectOne(`/api/households/${PRIVATE_ID}/accounts`).flush([outdatedCash()]);
      await refresh();
      expect(textOf(fieldOf(sheet, 'name'))).toContain('already has a savings goal with this name');
      expect(errorOf(sheet, 'account')).toContain('Choose another account');
      expect(errorOf(sheet, 'repeat')).toContain('Check this entry');
      expect([...selectOf(sheet, 'account').options].map(textOf)).not.toContain('Tagesgeld Urlaub');
      expect(sheet.querySelector('pn-banner')).toBeNull();
    });

    it.each([
      ['an icon', { icon: field('IS_IN'), targetCents: field('MAX') }, 'Target'],
      ['an amount', { accountId: field('IS_UUID'), targetCents: field('MAX') }, 'target'],
      ['an account', { accountId: field('IS_UUID'), dueDate: field('IS_IN') }, 'account'],
      ['a target date', { dueDate: field('IS_IN'), repeatRule: field('IS_IN') }, '3 months'],
      ['a rhythm', { 'repeatRule.type': field('IS_IN') }, 'repeat'],
    ])('moves the focus to %s that the API refuses', async (_name, errors, target) => {
      const { sheet, refresh } = await create();
      fill(sheet);
      click(sheet, 'Create savings goal');
      await answerCsrf();
      blur();
      failWith(POST, 400, ErrorCode.VALIDATION_FAILED, { errors });
      await refresh();
      expect(focused()).toBe(target);
    });

    it('shows the whole group, because its error stands below the last chip', async () => {
      const shown: (string | null)[] = [];
      // jsdom has no layout and no scrollIntoView.
      Element.prototype.scrollIntoView = function (this: Element) {
        shown.push(this.getAttribute('role'));
      };
      try {
        const { sheet, refresh } = await create();
        fill(sheet);
        click(sheet, 'Create savings goal');
        await answerCsrf();
        failWith(POST, 400, ErrorCode.VALIDATION_FAILED, { errors: { dueDate: field('IS_IN') } });
        await refresh();
        expect(shown).toContain('group');
      } finally {
        delete (Element.prototype as Partial<Element>).scrollIntoView;
      }
    });

    it('moves the focus to the first field that is missing or cannot be read', async () => {
      const { sheet, refresh } = await create();
      const submit = async () => {
        click(sheet, 'Create savings goal');
        await refresh();
        return focused();
      };
      click(sheet, 'Choose date');
      choose(sheet, 'Repeat', 'Custom');
      await refresh();
      typeInto(sheet, 'every', '0');
      expect(await submit()).toBe('name');
      typeInto(sheet, 'name', 'Urlaub');
      expect(await submit()).toBe('target');
      typeInto(sheet, 'target', '100');
      expect(await submit()).toBe('account');
      choose(sheet, 'Account', 'Tagesgeld Urlaub');
      expect(await submit()).toBe('dueDate');
      click(sheet, 'No target date');
      expect(await submit()).toBe('every');
    });

    it('says when the household has too many goals', async () => {
      const { sheet, refresh } = await create();
      fill(sheet);
      click(sheet, 'Create savings goal');
      await answerCsrf();
      blur();
      http()
        .expectOne(POST)
        .flush(
          { ...problem(409, ErrorCode.GOAL_LIMIT_REACHED), params: { limit: 100 } },
          { status: 409, statusText: 'Error' },
        );
      await refresh();
      expect(textOf(sheet.querySelector('pn-banner'))).toContain('100');
      expect(focused()).toBe('Create savings goal');
    });

    it('sends the same id again after a failure, so no second goal is created', async () => {
      const { sheet, refresh } = await create();
      fill(sheet);
      click(sheet, 'Create savings goal');
      await answerCsrf();
      const first = sent();
      first.request.error(new ProgressEvent('error'));
      await refresh();
      expect(textOf(sheet.querySelector('pn-banner'))).toContain('Not saved');
      click(sheet, 'Create savings goal');
      await settle();
      const second = sent();
      expect(second.body).toEqual(first.body);
      second.request.flush(goalInfo());
      await refresh();
    });

    it('reads the list again when the goal is already there with other values', async () => {
      const { sheet, refresh } = await create();
      fill(sheet);
      click(sheet, 'Create savings goal');
      await answerCsrf();
      failWith(POST, 409, ErrorCode.ID_CONFLICT);
      await settle();
      http().expectOne(LIST).flush([goalInfo()]);
      await refresh();
      expect(textOf(sheet.querySelector('pn-banner'))).toContain('Not saved');
    });

    it('cannot be sent offline and says why', async () => {
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      const { sheet } = await create();
      const submit = button(sheet, 'Create savings goal');
      expect(submit?.disabled).toBe(true);
      const hint = sheet.querySelector(`#${submit?.getAttribute('aria-describedby')}`);
      expect(textOf(hint)).toContain('You are offline.');
    });
  });

  describe('editing a goal', () => {
    const PATCH = { method: 'PATCH', url: `/api/goals/${GOAL_ID}` };
    const edit = (goal: Partial<GoalInfo> = {}) => open({ goal: goalInfo(goal) });
    /** Saves and returns the request that is waiting for an answer. */
    const save = async (sheet: HTMLElement) => {
      click(sheet, 'Save changes');
      await answerCsrf();
      return http().expectOne(PATCH);
    };

    it('shows the goal and that its deposits are kept', async () => {
      const { sheet } = await edit({
        dueDate: '2027-01-16',
        repeatRule: { type: 'custom', every: 2, unit: 'year' },
      });
      expect(textOf(sheet.querySelector('pn-banner'))).toContain('Previous deposits are kept.');
      expect(
        ['name', 'target', 'dueDate', 'every'].map(
          (name) => sheet.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.value,
        ),
      ).toEqual(['Urlaub Portugal', '2,400.00', '2027-01-16', '2']);
      expect(textOf(selectOf(sheet, 'account').selectedOptions[0])).toBe('Tagesgeld Urlaub');
      expect(sheet.querySelector('[role="radio"][aria-checked="true"]')?.ariaLabel).toBe('Plane');
      expect(textOf(sheet)).toContain('automatically restarts at €0.00');
      expect(button(sheet, 'Save changes')?.disabled).toBe(true);
    });

    it('speaks of a restart only when the goal repeats', async () => {
      const { sheet, refresh } = await edit();
      expect(textOf(sheet)).not.toContain('automatically restarts');
      choose(sheet, 'Repeat', 'Monthly');
      await refresh();
      expect(textOf(sheet)).toContain('automatically restarts at €0.00');
    });

    it.each<[string, Partial<GoalInfo>, (sheet: HTMLElement) => void, GoalUpdateRequest]>([
      ['the name', {}, (s) => typeInto(s, 'name', 'Reise '), { name: 'Reise' }],
      ['the target', {}, (s) => typeInto(s, 'target', '1,000'), { targetCents: 100_000 }],
      ['the account', {}, (s) => choose(s, 'Account', 'Spardose'), { accountId: CASH_ID }],
      [
        'no date any more',
        { dueDate: '2027-01-16' },
        (s) => click(s, 'No target date'),
        { dueDate: null },
      ],
      [
        'the rhythm',
        { repeatRule: { type: 'yearly' } },
        (s) => choose(s, 'Repeat', 'Don’t repeat'),
        { repeatRule: { type: 'none' } },
      ],
    ])('sends only what changed: %s', async (_, goal, change, body) => {
      const { sheet, refresh, ref } = await edit(goal);
      change(sheet);
      await refresh();
      const request = await save(sheet);
      expect(request.request.body).toEqual(body);
      request.flush(goalInfo({ name: 'Reise' }));
      await refresh();
      expect(await ref.closed).toMatchObject({ name: 'Reise' });
    });

    it('has nothing to save once a change is taken back', async () => {
      const { sheet, refresh } = await edit({ repeatRule: { type: 'yearly' } });
      choose(sheet, 'Repeat', 'Monthly');
      await refresh();
      expect(button(sheet, 'Save changes')?.disabled).toBe(false);
      choose(sheet, 'Repeat', 'Yearly');
      await refresh();
      expect(button(sheet, 'Save changes')?.disabled).toBe(true);
    });

    it('needs no account from a member who cannot see the accounts', async () => {
      const { sheet, refresh } = await edit({ accountId: null });
      expect(selectOf(sheet, 'account')).toBeNull();
      typeInto(sheet, 'name', 'Reise');
      await refresh();
      const request = await save(sheet);
      expect(request.request.body).toEqual({ name: 'Reise' });
      request.flush(goalInfo({ name: 'Reise', accountId: null }));
      await refresh();
    });

    it('closes when the goal has gone meanwhile', async () => {
      const { sheet, refresh, ref } = await edit();
      typeInto(sheet, 'name', 'Reise');
      await refresh();
      click(sheet, 'Save changes');
      await answerCsrf();
      failWith(PATCH, 404, ErrorCode.NOT_FOUND);
      await answerRefresh(me({}, 'en'));
      await refresh();
      expect(await ref.closed).toBe('gone');
    });
  });
});
