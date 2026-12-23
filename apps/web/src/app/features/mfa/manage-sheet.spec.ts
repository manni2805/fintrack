import { Component, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ErrorCode } from '@fintrack/shared';
import { withoutLoadingStates } from '../../../testing/loading-states';
import {
  ENROLMENT,
  RECOVERY_CODES,
  expectLabelsToWrap,
  keptByBrowser,
  mfaStatus,
  renderStep,
  setUpStepTest,
} from '../../../testing/mfa';
import {
  answerCsrf,
  button,
  click,
  failWith,
  field,
  fieldOf,
  http,
  me,
  settle,
  startSession,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { SessionService } from '../../core/auth/session.service';
import { FINTRACK_ICONS, provideFinTrackIcons } from '../../core/icons/fintrack-icons';
import { MfaManageSheet } from './manage-sheet';

const CODES = '/api/me/mfa/recovery-codes';
const REPLACE = '/api/me/mfa/replacement';
const REPLACE_CONFIRM = '/api/me/mfa/replacement/confirm';
const TURN_OFF = '/api/me/mfa/turn-off';
const PROOF = { currentPassword: 'my password 123', code: '123456' };
const NO_CONTENT = { status: 204, statusText: 'No Content' };

@Component({
  imports: [MfaManageSheet],
  template: `<button id="row" (click)="open.set(true)">Row</button>
    <ft-mfa-manage-sheet [(open)]="open" [status]="status()" (changed)="changes = changes + 1" />`,
})
class Host {
  readonly open = signal(false);
  readonly status = signal(mfaStatus());
  readonly sheet = viewChild.required(MfaManageSheet);
  changes = 0;
}

/** The path of a row's icon. */
const iconOf = (row: HTMLElement) =>
  row.querySelector('.pn-row-icon path')?.getAttribute('d') ?? undefined;

describe('B30 two-factor sign-in', () => {
  withoutLoadingStates();
  let app: ReturnType<typeof setUpStepTest>;
  beforeEach(() => (app = setUpStepTest([provideFinTrackIcons()])));
  afterEach(() => {
    http().verify();
    vi.unstubAllGlobals();
    document.body.querySelectorAll('pn-dialog-host').forEach((dialog) => dialog.remove());
  });

  async function openSheet(status = mfaStatus()) {
    await startSession({}, me({}, 'en'));
    const page = await renderStep(Host);
    page.host.status.set(status);
    const row = page.root.querySelector<HTMLButtonElement>('#row')!;
    row.focus();
    row.click();
    await page.refresh();
    const sheet = () => document.body.querySelector<HTMLElement>('.pn-sheet')!;
    const dialog = () =>
      [...document.body.querySelectorAll<HTMLElement>('[role="alertdialog"]')].at(-1)!;
    const title = () => textOf(sheet().querySelector('.pn-sheet-title'));
    /** Opens one of the three actions. */
    const choose = async (action: string) => {
      click(sheet(), action);
      await page.refresh();
    };
    /** Fills in password and code and sends them. */
    const prove = async (submit: string) => {
      typeInto(sheet(), 'currentPassword', PROOF.currentPassword);
      typeInto(sheet(), 'code', PROOF.code);
      click(sheet(), submit);
      await page.refresh();
    };
    return { ...page, row, sheet, dialog, title, choose, prove };
  }

  it('shows since when it is on and how many codes are left', async () => {
    const { sheet, title } = await openSheet();
    expect(title()).toBe('Two-factor sign-in');
    const [since, codes] = sheet().querySelectorAll<HTMLElement>('pn-list-row');
    expect(textOf(since!.querySelector('.pn-row-title'))).toBe('On since');
    expect(textOf(since!.querySelector('.pn-row-value'))).toBe('1 December');
    expect(iconOf(since!)).toBe(FINTRACK_ICONS['shield']);
    expect(textOf(codes)).toBe('10 recovery codes left');
    expect(iconOf(codes!)).toBe(FINTRACK_ICONS['key']);
    expect(codes!.querySelector<HTMLElement>('.pn-row-icon')!.style.background).toBe('');
    expect(button(sheet(), 'Turn off')).toBeDefined();
    expectLabelsToWrap(sheet());
    expect(sheet().contains(document.activeElement)).toBe(true);
  });

  it.each([
    [2, '2 recovery codes left'],
    [1, '1 recovery code left'],
    [0, 'No recovery codes left'],
  ])('%i codes: the row of the codes warns, and nothing else', async (recoveryCodesLeft, text) => {
    const { sheet } = await openSheet(mfaStatus({ recoveryCodesLeft }));
    const codes = [...sheet().querySelectorAll<HTMLElement>('pn-list-row')].at(-1)!;
    expect(textOf(codes.querySelector('.pn-row-title'))).toBe(text);
    expect(textOf(codes.querySelector('.pn-row-sub'))).toBe(
      'Create new ones before you need them.',
    );
    expect(codes.querySelector('.pn-row-sub > .ft-warning')).not.toBeNull();
    expect(codes.querySelector<HTMLElement>('.pn-row-icon')!.style.background).toBe(
      'var(--warning)',
    );
    expect(sheet().querySelector('pn-banner')).toBeNull();
  });

  it('cannot be turned off where the instance requires it, and says why', async () => {
    const { sheet } = await openSheet(mfaStatus({ policy: 'required' }));
    expect(button(sheet(), 'Turn off')).toBeUndefined();
    expect(textOf(sheet())).toContain('requires two-factor sign-in, so you cannot turn it off.');
    expect(button(sheet(), 'New recovery codes')).toBeDefined();
  });

  it('creates new recovery codes after password and code', async () => {
    const { sheet, title, choose, prove, refresh, host, dialog } = await openSheet();
    await choose('New recovery codes');
    expect(title()).toBe('New recovery codes');
    expect(button(sheet(), 'Create new codes')!.classList).toContain('pn-btn-filled');
    expect(document.activeElement).toBe(sheet().querySelector('input[name="currentPassword"]'));
    await prove('Create new codes');
    await answerCsrf('old');
    const request = http().expectOne({ method: 'POST', url: CODES });
    expect(request.request.body).toEqual(PROOF);
    request.flush({ recoveryCodes: RECOVERY_CODES });
    await refresh();
    expect([...sheet().querySelectorAll('li')].map(textOf)).toEqual(RECOVERY_CODES);
    expect(host.changes).toBe(1);

    sheet().querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click();
    await refresh();
    expect(textOf(dialog())).toContain('Close without saving the codes?');
    click(dialog(), 'Back to the codes');
    await refresh();
    click(sheet(), 'I have saved the codes');
    await refresh();
    expect(host.open()).toBe(false);
  });

  it('replaces the authenticator: the first code of the new one counts', async () => {
    const { sheet, choose, prove, refresh, host } = await openSheet();
    await choose('Replace authenticator');
    await prove('Continue');
    await answerCsrf('old');
    const request = http().expectOne({ method: 'POST', url: REPLACE });
    expect(request.request.body).toEqual(PROOF);
    request.flush(ENROLMENT);
    await refresh();
    expect(textOf(sheet().querySelector('.ft-mfa-key'))).toContain('JBSW Y3DP');
    expect(textOf(sheet())).toContain('All other devices will be signed out.');
    expect(button(sheet(), 'Use a recovery code')).toBeUndefined();
    expect(host.changes).toBe(1);

    typeInto(sheet(), 'code', '654321');
    click(sheet(), 'Replace authenticator');
    await settle();
    const confirm = http().expectOne(REPLACE_CONFIRM);
    expect(confirm.request.body).toEqual({ code: '654321' });
    confirm.flush(null, NO_CONTENT);
    await refresh();
    expect(host.open()).toBe(false);
    expect(host.changes).toBe(2);
    expect(app.toast).toHaveBeenCalledWith('Authenticator app replaced', { tone: 'success' });
  });

  it('a new key that expired leads back to password and code', async () => {
    const { sheet, choose, prove, refresh } = await openSheet();
    await choose('Replace authenticator');
    await prove('Continue');
    await answerCsrf('old');
    http().expectOne(REPLACE).flush(ENROLMENT);
    await refresh();
    typeInto(sheet(), 'code', '123456');
    click(sheet(), 'Replace authenticator');
    await settle();
    failWith(REPLACE_CONFIRM, 409, ErrorCode.MFA_ENROLMENT_EXPIRED);
    await refresh();
    expect(textOf(sheet().querySelector('pn-banner'))).toContain('The set-up has expired.');
    expect(sheet().querySelector('input[name="currentPassword"]')).not.toBeNull();
  });

  it('turns off only after a confirmation', async () => {
    const { sheet, choose, prove, refresh, host, dialog } = await openSheet();
    const red = 'pn-btn-destructive';
    expect(button(sheet(), 'Turn off')!.classList).toContain(red);
    await choose('Turn off');
    expect(button(sheet(), 'Turn off')!.classList).toContain(red);
    await prove('Turn off');
    expect(textOf(dialog())).toContain('Turn off two-factor sign-in?');
    expect(button(dialog(), 'Turn off')!.classList).toContain('pn-dialog-action-destructive');
    click(dialog(), 'Cancel');
    await refresh();
    http().expectNone(TURN_OFF);
    expect(host.open()).toBe(true);

    click(sheet(), 'Turn off');
    await refresh();
    click(dialog(), 'Turn off');
    await refresh();
    await answerCsrf('old');
    const request = http().expectOne({ method: 'POST', url: TURN_OFF });
    expect(request.request.body).toEqual(PROOF);
    request.flush(null, NO_CONTENT);
    await refresh();
    expect(host.open()).toBe(false);
    expect(host.changes).toBe(1);
    expect(app.toast).toHaveBeenCalledWith('Two-factor sign-in is off', { tone: 'success' });
  });

  it('403 on turning off: the state is read again and the overview explains it', async () => {
    const { sheet, choose, prove, refresh, host, dialog, title } = await openSheet();
    await choose('Turn off');
    await prove('Turn off');
    click(dialog(), 'Turn off');
    await refresh();
    await answerCsrf('old');
    failWith(TURN_OFF, 403, ErrorCode.FORBIDDEN);
    host.status.set(mfaStatus({ policy: 'required' }));
    await refresh();
    expect(host.changes).toBe(1);
    expect(title()).toBe('Two-factor sign-in');
    expect(textOf(sheet())).toContain('so you cannot turn it off.');
  });

  it('shows a wrong password and a wrong code at their fields', async () => {
    const { sheet, choose, prove, refresh } = await openSheet();
    await choose('New recovery codes');
    await prove('Create new codes');
    await answerCsrf('old');
    failWith(CODES, 400, ErrorCode.VALIDATION_FAILED, {
      errors: {
        currentPassword: field('CURRENT_PASSWORD_INCORRECT'),
        code: field('MFA_CODE_INVALID'),
      },
    });
    await refresh();
    const password = sheet().querySelector('input[name="currentPassword"]');
    expect(password?.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(password);
    expect(textOf(fieldOf(sheet(), 'code'))).toContain('The code is wrong');

    click(sheet(), 'Create new codes');
    await settle();
    failWith(CODES, 400, ErrorCode.VALIDATION_FAILED, {
      errors: { code: field('MFA_CODE_INVALID') },
    });
    await refresh();
    expect(document.activeElement).toBe(sheet().querySelector('input[name="code"]'));
  });

  it('a 429 offers the recovery code and keeps the form usable', async () => {
    const { sheet, choose, prove, refresh } = await openSheet();
    await choose('New recovery codes');
    await prove('Create new codes');
    await answerCsrf('old');
    failWith(CODES, 429, ErrorCode.RATE_LIMITED, { headers: { 'Retry-After': '17940' } });
    await refresh();
    const banner = () => textOf(sheet().querySelector('.pn-banner-warning'));
    expect(banner()).toContain('Too many attempts');
    expect(banner()).toContain('Try again in about 5 hours.');
    expect(banner()).toContain('A recovery code may still work.');
    expect(button(sheet(), 'Create new codes')?.disabled).toBe(false);

    click(sheet(), 'Use a recovery code');
    await refresh();
    expect(sheet().querySelector('.pn-banner-warning')).toBeNull();
    expect(sheet().querySelector<HTMLInputElement>('input[name="currentPassword"]')?.value).toBe(
      PROOF.currentPassword,
    );
    typeInto(sheet(), 'code', RECOVERY_CODES[0]!);
    click(sheet(), 'Create new codes');
    await settle();
    const request = http().expectOne(CODES);
    expect(request.request.body).toEqual({ ...PROOF, code: RECOVERY_CODES[0] });
    request.flush({ recoveryCodes: RECOVERY_CODES });
    await refresh();
    expect(sheet().querySelectorAll('li')).toHaveLength(10);
  });

  it('turned off in another tab: closes with the reason, and the page reads the state', async () => {
    const { choose, prove, refresh, host } = await openSheet();
    await choose('New recovery codes');
    await prove('Create new codes');
    await answerCsrf('old');
    failWith(CODES, 409, ErrorCode.MFA_NOT_ENABLED);
    await refresh();
    expect(host.open()).toBe(false);
    expect(host.changes).toBe(1);
    expect(app.toast).toHaveBeenCalledWith('No second factor is set up.', { tone: 'danger' });
  });

  it('"Back" returns to the overview, keeps the focus in the sheet and drops the input', async () => {
    const { sheet, choose, refresh, title } = await openSheet();
    await choose('Turn off');
    const actions = [...sheet().querySelectorAll('.pn-sheet-actions button')];
    expect(actions.map(textOf)).toEqual(['Turn off', 'Back']);
    typeInto(sheet(), 'currentPassword', PROOF.currentPassword);
    click(sheet(), 'Back');
    await refresh();
    expect(title()).toBe('Two-factor sign-in');
    expect(document.activeElement).not.toBe(document.body);
    expect(sheet().contains(document.activeElement)).toBe(true);
    await choose('Turn off');
    expect(sheet().querySelector<HTMLInputElement>('input[name="currentPassword"]')?.value).toBe(
      '',
    );
  });

  it('does not send an empty code', async () => {
    const { sheet, choose, refresh } = await openSheet();
    await choose('Turn off');
    typeInto(sheet(), 'currentPassword', PROOF.currentPassword);
    click(sheet(), 'Turn off');
    await refresh();
    expect(textOf(fieldOf(sheet(), 'code'))).toContain('Enter the code.');
    expect(document.activeElement).toBe(sheet().querySelector('input[name="code"]'));
    expect(document.body.querySelector('[role="alertdialog"]')).toBeNull();
  });

  describe('asked for new codes twice, because the sheet was closed while the first request ran', () => {
    const NEWER = RECOVERY_CODES.map((code) => code.replace(/^.{4}/, 'ZZZZ'));

    async function askTwice() {
      const page = await openSheet();
      const ask = async () => {
        await page.choose('New recovery codes');
        await page.prove('Create new codes');
      };
      await ask();
      await answerCsrf('old');
      const first = http().expectOne(CODES);
      page.sheet().querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click();
      await page.refresh();
      page.row.click();
      await page.refresh();
      await ask();
      const second = http().expectOne(CODES);
      const shown = () => [...document.body.querySelectorAll('.pn-sheet li')].map(textOf);
      return { ...page, first, second, shown };
    }

    it('a late first answer does not replace the newer codes', async () => {
      const { first, second, shown, refresh } = await askTwice();
      second.flush({ recoveryCodes: NEWER });
      await refresh();
      first.flush({ recoveryCodes: RECOVERY_CODES });
      await refresh();
      expect(shown()).toEqual(NEWER);
    });

    it('leaving does not wait for the first answer, which would not be shown any more', async () => {
      const { second, host, refresh, sheet } = await askTwice();
      second.flush({ recoveryCodes: NEWER });
      await refresh();
      click(sheet(), 'I have saved the codes');
      await refresh();
      const left = vi.fn();
      void host.sheet().mayLeave().then(left);
      await settle();
      expect(left).toHaveBeenCalledWith(true);
    });

    it('after a failed second request the first codes still count, so leaving waits for them', async () => {
      const { first, second, host, shown, refresh } = await askTwice();
      second.error(new ProgressEvent('error'));
      await refresh();
      const left = vi.fn();
      void host.sheet().mayLeave().then(left);
      await settle();
      expect(left).not.toHaveBeenCalled();
      first.flush({ recoveryCodes: RECOVERY_CODES });
      await refresh();
      expect(shown()).toEqual(RECOVERY_CODES);
    });

    it('neither answer shows codes after the session ended', async () => {
      const { first, second, host, refresh } = await askTwice();
      TestBed.inject(SessionService).endLocally();
      // The app no longer waits for them.
      expect([first.cancelled, second.cancelled]).toEqual([true, true]);
      await refresh();
      expect(host.open()).toBe(false);
    });
  });

  it('shows the codes of the next user when the page stays open after a session ended', async () => {
    const { row, sheet, choose, prove, refresh } = await openSheet();
    TestBed.inject(SessionService).endLocally();
    await refresh();
    row.click();
    await refresh();
    await choose('New recovery codes');
    await prove('Create new codes');
    await answerCsrf('old');
    http().expectOne(CODES).flush({ recoveryCodes: RECOVERY_CODES });
    await refresh();
    expect([...sheet().querySelectorAll('li')].map(textOf)).toEqual(RECOVERY_CODES);
  });

  it('"Back" is disabled while a request runs, so a late answer cannot jump ahead', async () => {
    const { sheet, choose, prove, refresh } = await openSheet();
    await choose('Replace authenticator');
    await prove('Continue');
    expect(button(sheet(), 'Back')?.disabled).toBe(true);
    await answerCsrf('old');
    http().expectOne(REPLACE).flush(ENROLMENT);
    await refresh();
    expect(button(sheet(), 'Back')?.disabled).toBe(false);
    typeInto(sheet(), 'code', '654321');
    click(sheet(), 'Replace authenticator');
    await refresh();
    expect(button(sheet(), 'Back')?.disabled).toBe(true);
    http().expectOne(REPLACE_CONFIRM).flush(null, NO_CONTENT);
    await refresh();
  });

  it('keeps the primary action and "Back" below it at the bottom edge', async () => {
    const { sheet, choose, prove, refresh } = await openSheet();
    const atTheEdge = () =>
      [...sheet().querySelectorAll('.pn-sheet-actions button')].map(textOf).filter(Boolean);
    await choose('Replace authenticator');
    expect(atTheEdge()).toEqual(['Continue', 'Back']);
    expectLabelsToWrap(sheet());
    // "Use a recovery code" comes right after the field it changes.
    const field = sheet().querySelector('ft-mfa-code-field')!;
    expect(textOf(field.nextElementSibling)).toBe('Use a recovery code');
    await prove('Continue');
    await answerCsrf('old');
    http().expectOne(REPLACE).flush(ENROLMENT);
    await refresh();
    expect(atTheEdge()).toEqual(['Replace authenticator', 'Back']);
  });

  it('offline: readable, every action is disabled and says why', async () => {
    const { sheet, refresh } = await openSheet();
    app.online.set(false);
    await refresh();
    expect(textOf(sheet())).toContain('10 recovery codes left');
    for (const label of ['New recovery codes', 'Replace authenticator', 'Turn off']) {
      const action = button(sheet(), label)!;
      expect(action.disabled).toBe(true);
      const reason = document.getElementById(action.getAttribute('aria-describedby')!);
      expect(textOf(reason)).toContain('You are offline.');
    }
  });

  it('keeps password, key and codes in memory only', async () => {
    const { sheet, choose, prove, refresh } = await openSheet();
    await choose('Replace authenticator');
    await prove('Continue');
    await answerCsrf('old');
    http().expectOne(REPLACE).flush(ENROLMENT);
    await refresh();
    expect(sheet().querySelector('.ft-mfa-key')).not.toBeNull();
    const kept = await keptByBrowser();
    expect(kept).not.toContain(PROOF.currentPassword);
    expect(kept).not.toContain(ENROLMENT.secret);
  });
});
