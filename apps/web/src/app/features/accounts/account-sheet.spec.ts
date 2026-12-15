import { TestBed } from '@angular/core/testing';
import {
  type AccountCreateRequest,
  type AccountInfo,
  type AccountUpdateRequest,
  ErrorCode,
} from '@fintrack/shared';
import { NOW, SAVINGS_ID, accountInfo } from '../../../testing/accounts';
import { answerRefresh, PRIVATE_ID, openSheet } from '../../../testing/households';
import {
  answerCsrf,
  button,
  click,
  failWith,
  field,
  fieldOf,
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
import { AccountSheet, type AccountSheetData } from './account-sheet';

const POST = { method: 'POST', url: `/api/households/${PRIVATE_ID}/accounts` };

/** Chooses an option of the select labelled `label` as a user would. */
function choose(sheet: HTMLElement, label: string, option: string): void {
  const select = [...sheet.querySelectorAll('pn-select')]
    .find((s) => textOf(s.querySelector('label')) === label)
    ?.querySelector('select');
  const index = [...(select?.options ?? [])].findIndex((o) => textOf(o) === option);
  if (!select || index < 0) throw new Error(`no option "${option}" in "${label}"`);
  select.selectedIndex = index;
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('B09 account sheet', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [...provideTestApp(), { provide: CLOCK, useValue: () => NOW }],
    }),
  );
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
    document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove());
  });

  async function open(data: AccountSheetData) {
    await startSession({}, me({}, 'en'));
    return openSheet<AccountInfo | 'gone'>(AccountSheet, data);
  }

  describe('adding an account', () => {
    const add = () => open({ householdId: PRIVATE_ID });
    /** The body of the request that is waiting for an answer. */
    const sent = () => {
      const request = http().expectOne(POST);
      return { request, body: request.request.body as AccountCreateRequest };
    };

    it('needs a name', async () => {
      const { sheet, refresh } = await add();
      expect(textOf(sheet)).toContain('You enter the balance yourself');
      typeInto(sheet, 'name', '   ');
      click(sheet, 'Add account');
      await refresh();
      expect(textOf(fieldOf(sheet, 'name'))).toContain('Fill in this field.');
      http().expectNone(POST);
    });

    it('sends the id of the device, the type and a bank of the list', async () => {
      const { sheet, refresh, ref } = await add();
      typeInto(sheet, 'name', '  Tagesgeld ');
      choose(sheet, 'Account type', 'Savings account');
      choose(sheet, 'Bank (optional)', 'ING');
      typeInto(sheet, 'balance', '8,450');
      click(sheet, 'Add account');
      await answerCsrf();
      const { request, body } = sent();
      expect(body).toEqual({
        id: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-7/) as string,
        name: 'Tagesgeld',
        type: 'savings',
        bankKey: 'ing',
        bankName: null,
        balanceCents: 845_000,
      });
      request.flush(accountInfo());
      await refresh();
      expect(await ref.closed).toMatchObject({ name: 'Tagesgeld Urlaub' });
    });

    it('needs neither a bank nor a balance', async () => {
      const { sheet, refresh } = await add();
      typeInto(sheet, 'name', 'Girokonto');
      click(sheet, 'Add account');
      await answerCsrf();
      const { request, body } = sent();
      expect(body).toMatchObject({
        type: 'checking',
        bankKey: null,
        bankName: null,
        balanceCents: 0,
      });
      request.flush(accountInfo());
      await refresh();
    });

    it('adds an overdrawn account', async () => {
      const { sheet, refresh } = await add();
      typeInto(sheet, 'name', 'Girokonto');
      typeInto(sheet, 'balance', '35');
      sheet.querySelector<HTMLInputElement>('input[type="checkbox"]')?.click();
      click(sheet, 'Add account');
      await answerCsrf();
      const { request, body } = sent();
      expect(body.balanceCents).toBe(-3_500);
      request.flush(accountInfo());
      await refresh();
    });

    it('takes a bank that is not in the list, which then needs a name', async () => {
      const { sheet, refresh } = await add();
      expect(sheet.querySelector('input[name="bankName"]')).toBeNull();
      typeInto(sheet, 'name', 'Girokonto');
      choose(sheet, 'Bank (optional)', 'Other bank');
      await refresh();
      click(sheet, 'Add account');
      await refresh();
      expect(textOf(fieldOf(sheet, 'bankName'))).toContain('Fill in this field.');
      typeInto(sheet, 'bankName', ' Bank am Platz ');
      click(sheet, 'Add account');
      await answerCsrf();
      const { request, body } = sent();
      expect(body).toMatchObject({ bankKey: null, bankName: 'Bank am Platz' });
      request.flush(accountInfo());
      await refresh();
    });

    it('does not send an amount it cannot read', async () => {
      const { sheet, refresh } = await add();
      typeInto(sheet, 'name', 'Girokonto');
      typeInto(sheet, 'balance', 'viel');
      click(sheet, 'Add account');
      await refresh();
      expect(textOf(fieldOf(sheet, 'balance'))).toContain('Enter an amount such as 12.50.');
      http().expectNone(POST);
    });

    it('shows a name that is taken at the field', async () => {
      const { sheet, refresh } = await add();
      typeInto(sheet, 'name', 'Girokonto');
      click(sheet, 'Add account');
      await answerCsrf();
      failWith(POST, 400, ErrorCode.VALIDATION_FAILED, {
        errors: { name: field('ACCOUNT_NAME_TAKEN') },
      });
      await refresh();
      expect(textOf(fieldOf(sheet, 'name'))).toContain('already has an account with this name');
      expect(sheet.querySelector('pn-banner')).toBeNull();
    });

    it('sends the same id again after a failure, so no second account is created', async () => {
      const { sheet, refresh } = await add();
      typeInto(sheet, 'name', 'Girokonto');
      click(sheet, 'Add account');
      await answerCsrf();
      const first = sent();
      first.request.error(new ProgressEvent('error'));
      await refresh();
      expect(textOf(sheet.querySelector('pn-banner'))).toContain('Not saved');
      click(sheet, 'Add account');
      await settle();
      const second = sent();
      expect(second.body).toEqual(first.body);
      second.request.flush(accountInfo());
      await refresh();
    });

    it('says so when the clock of the device is wrong, and takes a new id afterwards', async () => {
      const { sheet, refresh } = await add();
      typeInto(sheet, 'name', 'Girokonto');
      click(sheet, 'Add account');
      await answerCsrf();
      const { request: first, body: refused } = sent();
      first.flush(
        problem(400, ErrorCode.VALIDATION_FAILED, { id: field('CLIENT_ID_OUT_OF_WINDOW') }),
        { status: 400, statusText: 'Error' },
      );
      await refresh();
      expect(textOf(sheet.querySelector('pn-banner'))).toContain('date and time on your device');
      click(sheet, 'Add account');
      await settle();
      const { request, body } = sent();
      expect(body.id).not.toBe(refused.id);
      request.flush(accountInfo());
      await refresh();
    });

    it('explains an id conflict and reads the list again', async () => {
      const { sheet, refresh } = await add();
      const load = vi.spyOn(TestBed.inject(AccountsService), 'load');
      typeInto(sheet, 'name', 'Girokonto');
      click(sheet, 'Add account');
      await answerCsrf();
      failWith(POST, 409, ErrorCode.ID_CONFLICT);
      await refresh();
      expect(textOf(sheet.querySelector('pn-banner'))).toContain('may already be saved');
      expect(load).toHaveBeenCalledOnce();
    });

    it('cannot be saved offline and says why', async () => {
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      const { sheet } = await add();
      const save = button(sheet, 'Add account');
      expect(save?.disabled).toBe(true);
      const hint = sheet.querySelector(`#${save?.getAttribute('aria-describedby')}`);
      expect(textOf(hint)).toContain('You are offline.');
    });

    it('closes as gone when the accounts are no longer shared (404)', async () => {
      const { sheet, refresh, ref } = await add();
      typeInto(sheet, 'name', 'Girokonto');
      click(sheet, 'Add account');
      await answerCsrf();
      failWith(POST, 404, ErrorCode.NOT_FOUND);
      await answerRefresh(me({}, 'en'));
      await refresh();
      expect(await ref.closed).toBe('gone');
    });
  });

  describe('editing an account', () => {
    const PATCH = { method: 'PATCH', url: `/api/accounts/${SAVINGS_ID}` };
    const edit = (overrides: Partial<AccountInfo> = {}) =>
      open({ account: accountInfo(overrides) });

    it('shows the account without its balance and saves nothing while nothing changed', async () => {
      const { sheet, refresh } = await edit();
      expect(sheet.querySelector<HTMLInputElement>('input[name="name"]')?.value).toBe(
        'Tagesgeld Urlaub',
      );
      const chosen = [...sheet.querySelectorAll('select')].map((s) => textOf(s.selectedOptions[0]));
      expect(chosen).toEqual(['Savings account', 'ING']);
      expect(sheet.querySelector('ft-amount-field')).toBeNull();
      expect(textOf(sheet)).not.toContain('You enter the balance yourself');
      expect(button(sheet, 'Save changes')?.disabled).toBe(true);
      typeInto(sheet, 'name', 'Tagesgeld');
      await refresh();
      expect(button(sheet, 'Save changes')?.disabled).toBe(false);
    });

    it.each<[string, Partial<AccountInfo>, (sheet: HTMLElement) => void, AccountUpdateRequest]>([
      ['the name', {}, (s) => typeInto(s, 'name', 'Reise'), { name: 'Reise' }],
      ['the type', {}, (s) => choose(s, 'Account type', 'Depot'), { type: 'depot' }],
      [
        'another bank of the list',
        {},
        (s) => choose(s, 'Bank (optional)', 'DKB'),
        { bankKey: 'dkb', bankName: null },
      ],
      [
        'no bank any more',
        {},
        (s) => choose(s, 'Bank (optional)', 'No bank'),
        { bankKey: null, bankName: null },
      ],
      [
        'the name of an own bank',
        { bankKey: null, bankName: 'Bank am Platz' },
        (s) => typeInto(s, 'bankName', 'Bank am Markt'),
        { bankKey: null, bankName: 'Bank am Markt' },
      ],
    ])('sends only what changed: %s', async (_, account, change, body) => {
      const { sheet, refresh, ref } = await edit(account);
      change(sheet);
      await refresh();
      click(sheet, 'Save changes');
      await answerCsrf();
      const patch = http().expectOne(PATCH);
      expect(patch.request.body).toEqual(body);
      patch.flush(accountInfo({ name: 'Saved' }));
      await refresh();
      expect(await ref.closed).toMatchObject({ name: 'Saved' });
    });

    it('closes as gone when the account has disappeared (404)', async () => {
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
