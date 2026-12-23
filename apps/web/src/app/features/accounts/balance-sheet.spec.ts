import { TestBed } from '@angular/core/testing';
import { type AccountInfo, ErrorCode } from '@fintrack/shared';
import { NOW, SAVINGS_ID, accountInfo } from '../../../testing/accounts';
import { answerRefresh, openSheet } from '../../../testing/households';
import { withoutLoadingStates } from '../../../testing/loading-states';
import {
  answerCsrf,
  blur,
  button,
  click,
  failWith,
  field,
  fieldOf,
  focused,
  http,
  me,
  provideTestApp,
  startSession,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { ReloginService } from '../../core/auth/relogin.service';
import { SessionService } from '../../core/auth/session.service';
import { CLOCK } from '../../core/clock';
import { BalanceSheet } from './balance-sheet';

const PUT = { method: 'PUT', url: `/api/accounts/${SAVINGS_ID}/balance` };

describe('B10 change balance', () => {
  withoutLoadingStates();
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [...provideTestApp({ routes }), { provide: CLOCK, useValue: () => NOW }],
    }),
  );
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
    document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove());
  });

  async function open(account = accountInfo()) {
    await startSession({}, me({}, 'en'));
    return openSheet<AccountInfo | 'gone'>(BalanceSheet, { account });
  }
  const value = (sheet: HTMLElement) =>
    sheet.querySelector<HTMLInputElement>('input[name="balance"]')?.value;

  it('names the account with its balance and needs an amount', async () => {
    const { sheet, refresh } = await open();
    expect(textOf(sheet)).toContain('Currently €8,450.00 on “Tagesgeld Urlaub”.');
    expect(textOf(fieldOf(sheet, 'balance'))).toContain('For an empty account, enter €0.00.');
    click(sheet, 'Save balance');
    await refresh();
    expect(textOf(fieldOf(sheet, 'balance'))).toContain('Enter an amount.');
    expect(focused()).toBe('balance');
    http().expectNone(PUT);
  });

  it.each([
    ['8,500', 850_000],
    ['0', 0],
    ['-120.50', -12_050],
    ['8450', 845_000],
  ])('saves %s and closes with the account', async (typed, balanceCents) => {
    const { sheet, refresh, ref } = await open();
    typeInto(sheet, 'balance', typed);
    click(sheet, 'Save balance');
    await answerCsrf();
    const put = http().expectOne(PUT);
    expect(put.request.body).toEqual({ balanceCents });
    put.flush(accountInfo({ balanceCents }));
    await refresh();
    expect(await ref.closed).toMatchObject({ balanceCents });
  });

  it('starts with “Overdrawn” on for a negative balance, and keeps it negative', async () => {
    const { sheet, refresh } = await open(accountInfo({ balanceCents: -12_050 }));
    const overdrawn = sheet.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(overdrawn?.checked).toBe(true);
    typeInto(sheet, 'balance', '80');
    click(sheet, 'Save balance');
    await answerCsrf();
    const put = http().expectOne(PUT);
    expect(put.request.body).toEqual({ balanceCents: -8_000 });
    put.flush(accountInfo({ balanceCents: -8_000 }));
    await refresh();
  });

  it('keeps the input and says “Not saved” when saving fails', async () => {
    const { sheet, refresh } = await open();
    typeInto(sheet, 'balance', '8500');
    click(sheet, 'Save balance');
    await answerCsrf();
    blur();
    failWith(PUT, 500, ErrorCode.INTERNAL_ERROR);
    await refresh();
    expect(textOf(sheet.querySelector('pn-banner'))).toContain('Not saved');
    expect(value(sheet)).toBe('8500');
    expect(focused()).toBe('Save balance');
  });

  it('shows an error of the API at the field', async () => {
    const { sheet, refresh } = await open();
    typeInto(sheet, 'balance', '8500');
    click(sheet, 'Save balance');
    await answerCsrf();
    blur();
    failWith(PUT, 400, ErrorCode.VALIDATION_FAILED, { errors: { balanceCents: field('MAX') } });
    await refresh();
    expect(textOf(fieldOf(sheet, 'balance'))).toContain('Check this entry.');
    expect(focused()).toBe('balance');
    expect(sheet.querySelector('pn-banner')).toBeNull();
  });

  it('says that the right is missing (403)', async () => {
    const { sheet, refresh } = await open();
    typeInto(sheet, 'balance', '8500');
    click(sheet, 'Save balance');
    await answerCsrf();
    failWith(PUT, 403, ErrorCode.FORBIDDEN);
    await answerRefresh(me({}, 'en'));
    await refresh();
    expect(textOf(sheet.querySelector('pn-banner'))).toContain('You don’t have permission');
  });

  it('closes as gone when the account has disappeared (404)', async () => {
    const { sheet, refresh, ref } = await open();
    typeInto(sheet, 'balance', '8500');
    click(sheet, 'Save balance');
    await answerCsrf();
    failWith(PUT, 404, ErrorCode.NOT_FOUND);
    await answerRefresh(me({}, 'en'));
    await refresh();
    expect(await ref.closed).toBe('gone');
  });

  it('cannot be saved offline and says why', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { sheet } = await open();
    const save = button(sheet, 'Save balance');
    expect(save?.disabled).toBe(true);
    const hint = sheet.querySelector(`#${save?.getAttribute('aria-describedby')}`);
    expect(textOf(hint)).toContain('You are offline.');
  });

  it('keeps the input while the user signs in again (E5), and closes when the session ends', async () => {
    const { sheet, refresh, ref } = await open();
    typeInto(sheet, 'balance', '8500');
    click(sheet, 'Save balance');
    await answerCsrf();
    failWith(PUT, 401, ErrorCode.UNAUTHENTICATED);
    await refresh();
    expect(TestBed.inject(ReloginService).open()).toBe(true);
    expect(value(sheet)).toBe('8500');
    expect(sheet.querySelector('pn-banner')).toBeNull();
    TestBed.inject(ReloginService).discard();
    await refresh();
    expect(await ref.closed).toBeUndefined();
    expect(TestBed.inject(SessionService).me()).toBeNull();
  });
});
