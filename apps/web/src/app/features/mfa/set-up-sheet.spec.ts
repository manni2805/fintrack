import { Component, signal, viewChild } from '@angular/core';
import { ErrorCode } from '@fintrack/shared';
import {
  ENROLMENT,
  RECOVERY_CODES,
  keptByBrowser,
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
import { TestBed } from '@angular/core/testing';
import { SessionService } from '../../core/auth/session.service';
import { MfaSetUpSheet } from './set-up-sheet';

const START = '/api/me/mfa/enrolment';
const CONFIRM = '/api/me/mfa/enrolment/confirm';

@Component({
  imports: [MfaSetUpSheet],
  template: `<button id="row" (click)="open.set(true)">Row</button>
    <ft-mfa-set-up-sheet [(open)]="open" (changed)="changes = changes + 1" />`,
})
class Host {
  readonly open = signal(false);
  readonly sheet = viewChild.required(MfaSetUpSheet);
  changes = 0;
}

describe('B29 set up two-factor sign-in', () => {
  let app: ReturnType<typeof setUpStepTest>;
  beforeEach(() => (app = setUpStepTest()));
  afterEach(() => {
    http().verify();
    vi.unstubAllGlobals();
    document.body.querySelectorAll('pn-dialog-host').forEach((dialog) => dialog.remove());
  });

  async function openSheet() {
    await startSession({}, me({}, 'en'));
    const page = await renderStep(Host);
    const row = page.root.querySelector<HTMLButtonElement>('#row')!;
    row.focus();
    row.click();
    await page.refresh();
    const sheet = () => document.body.querySelector<HTMLElement>('.pn-sheet')!;
    const dialog = () =>
      [...document.body.querySelectorAll<HTMLElement>('[role="alertdialog"]')].at(-1)!;
    return { ...page, row, sheet, dialog };
  }

  async function openWithKey() {
    const page = await openSheet();
    typeInto(page.sheet(), 'currentPassword', 'my password 123');
    click(page.sheet(), 'Continue');
    await answerCsrf('old');
    const request = http().expectOne({ method: 'POST', url: START });
    expect(request.request.body).toEqual({ currentPassword: 'my password 123' });
    request.flush(ENROLMENT);
    await page.refresh();
    return page;
  }

  async function openWithCodes() {
    const page = await openWithKey();
    typeInto(page.sheet(), 'code', '123456');
    click(page.sheet(), 'Turn on');
    await settle();
    const request = http().expectOne(CONFIRM);
    expect(request.request.body).toEqual({ code: '123456' });
    request.flush({ recoveryCodes: RECOVERY_CODES });
    await page.refresh();
    return page;
  }

  it('starts with the current password, which has the focus', async () => {
    const { sheet } = await openSheet();
    expect(textOf(sheet().querySelector('.pn-sheet-title'))).toBe('Set up two-factor sign-in');
    expect(document.activeElement).toBe(sheet().querySelector('input[name="currentPassword"]'));
    expect(sheet().querySelector('input[name="code"]')).toBeNull();
  });

  it('password, authenticator, recovery codes, done: the focus goes back to the row', async () => {
    const { sheet, refresh, host, row } = await openWithKey();
    expect(sheet().querySelector('input[name="currentPassword"]')).toBeNull();
    expect(textOf(sheet().querySelector('.ft-mfa-key'))).toContain('JBSW Y3DP');
    expect(textOf(sheet())).toContain('All other devices will be signed out.');
    expect(textOf(document.activeElement)).toBe('Connect your authenticator app');
    expect(host.changes).toBe(0);

    typeInto(sheet(), 'code', '123456');
    click(sheet(), 'Turn on');
    await settle();
    http().expectOne(CONFIRM).flush({ recoveryCodes: RECOVERY_CODES });
    await refresh();
    expect([...sheet().querySelectorAll('li')].map(textOf)).toEqual(RECOVERY_CODES);
    expect(sheet().querySelector('.ft-mfa-key')).toBeNull();
    expect(textOf(document.activeElement)).toBe('Save your recovery codes');
    expect(host.changes).toBe(1);

    click(sheet(), 'I have saved the codes');
    await refresh();
    expect(host.open()).toBe(false);
    expect(app.toast).toHaveBeenCalledWith('Two-factor sign-in is on', { tone: 'success' });
    expect(document.activeElement).toBe(row);
  });

  it('shows a wrong password at its field', async () => {
    const { sheet, refresh } = await openSheet();
    typeInto(sheet(), 'currentPassword', 'my password 123');
    click(sheet(), 'Continue');
    await answerCsrf('old');
    failWith(START, 400, ErrorCode.VALIDATION_FAILED, {
      errors: { currentPassword: field('CURRENT_PASSWORD_INCORRECT') },
    });
    await refresh();
    const input = sheet().querySelector('input[name="currentPassword"]');
    expect(input?.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(input);
    // The focus did not move, so the error has to be announced.
    const alerts = [...sheet().querySelectorAll('ft-mfa-proof-step [role="alert"]')].map(textOf);
    expect(alerts.join()).not.toBe('');
  });

  it('shows the waiting time of a 429', async () => {
    const { sheet, refresh } = await openSheet();
    typeInto(sheet(), 'currentPassword', 'my password 123');
    click(sheet(), 'Continue');
    await answerCsrf('old');
    failWith(START, 429, ErrorCode.RATE_LIMITED, { headers: { 'Retry-After': '120' } });
    await refresh();
    expect(textOf(sheet().querySelector('.pn-banner-warning'))).toContain(
      'Try again in 2 minutes.',
    );
    // Only a password was asked for.
    expect(textOf(sheet())).not.toContain('A recovery code may still work.');
  });

  it('set up in another tab meanwhile: says so, and the page reads the state again', async () => {
    const { sheet, refresh, host } = await openSheet();
    typeInto(sheet(), 'currentPassword', 'my password 123');
    click(sheet(), 'Continue');
    await answerCsrf('old');
    failWith(START, 409, ErrorCode.MFA_ALREADY_ENABLED);
    await refresh();
    expect(textOf(sheet().querySelector('pn-banner'))).toContain('already set up');
    expect(host.changes).toBe(1);
  });

  it('a key that expired leads back to the password with the reason', async () => {
    const { sheet, refresh } = await openWithKey();
    typeInto(sheet(), 'code', '123456');
    click(sheet(), 'Turn on');
    await settle();
    failWith(CONFIRM, 409, ErrorCode.MFA_ENROLMENT_EXPIRED);
    await refresh();
    expect(textOf(sheet().querySelector('pn-banner'))).toContain('The set-up has expired.');
    expect(sheet().querySelector('.ft-mfa-key')).toBeNull();
    expect(document.activeElement).toBe(sheet().querySelector('input[name="currentPassword"]'));
  });

  it('shows a wrong code at its field', async () => {
    const { sheet, refresh } = await openWithKey();
    typeInto(sheet(), 'code', '123456');
    click(sheet(), 'Turn on');
    await settle();
    failWith(CONFIRM, 400, ErrorCode.VALIDATION_FAILED, {
      errors: { code: field('MFA_CODE_INVALID') },
    });
    await refresh();
    expect(textOf(fieldOf(sheet(), 'code'))).toContain('The code is wrong');
  });

  it('closing before the first code asks nothing and forgets the key', async () => {
    const { sheet, refresh, host, row } = await openWithKey();
    sheet().querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click();
    await refresh();
    expect(host.open()).toBe(false);
    row.click();
    await refresh();
    expect(sheet().querySelector('input[name="currentPassword"]')).not.toBeNull();
    expect(sheet().querySelector('.ft-mfa-key')).toBeNull();
  });

  it.each([
    [
      'X',
      (sheet: HTMLElement) => sheet.querySelector<HTMLElement>('[aria-label="Close"]')!.click(),
    ],
    [
      'Escape',
      (sheet: HTMLElement) =>
        sheet.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
    ],
  ])('%s asks before the recovery codes are lost', async (_, close) => {
    const { sheet, refresh, host, dialog } = await openWithCodes();
    close(sheet());
    await refresh();
    expect(host.open()).toBe(true);
    expect(textOf(dialog())).toContain('Close without saving the codes?');
    click(dialog(), 'Back to the codes');
    await refresh();
    expect(sheet().querySelectorAll('li')).toHaveLength(10);
    close(sheet());
    await refresh();
    click(dialog(), 'Close anyway');
    await refresh();
    expect(host.open()).toBe(false);
  });

  it('tells the page that leaving it needs an answer while codes are shown', async () => {
    const { host, refresh, dialog } = await openWithCodes();
    const leaving = host.sheet().mayLeave();
    await refresh();
    click(dialog(), 'Back to the codes');
    await expect(leaving).resolves.toBe(false);
    host.open.set(false);
    await refresh();
    await expect(host.sheet().mayLeave()).resolves.toBe(true);
  });

  it('a key that arrives after closing is dropped', async () => {
    const { sheet, refresh, host, row } = await openSheet();
    typeInto(sheet(), 'currentPassword', 'my password 123');
    click(sheet(), 'Continue');
    await answerCsrf('old');
    sheet().querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click();
    await refresh();
    http().expectOne(START).flush(ENROLMENT);
    await refresh();
    expect(host.open()).toBe(false);
    row.click();
    await refresh();
    expect(sheet().querySelector('.ft-mfa-key')).toBeNull();
  });

  it('shows the codes also when the sheet was closed while the code was checked', async () => {
    const { sheet, refresh, host } = await openWithKey();
    typeInto(sheet(), 'code', '123456');
    click(sheet(), 'Turn on');
    await settle();
    sheet().querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click();
    await refresh();
    http().expectOne(CONFIRM).flush({ recoveryCodes: RECOVERY_CODES });
    await refresh();
    expect(host.open()).toBe(true);
    expect(sheet().querySelectorAll('li')).toHaveLength(10);
  });

  it('forgets the codes once the sheet has closed', async () => {
    const { sheet, refresh } = await openWithCodes();
    /** The step with the codes keeps the browser from closing the tab as long as it lives. */
    const codesLive = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(codesLive()).toBe(true);
    click(sheet(), 'I have saved the codes');
    await refresh();
    await vi.waitFor(async () => {
      await refresh();
      expect(codesLive()).toBe(false);
    });
  });

  it('closes when the session ends here', async () => {
    const { host, refresh } = await openWithCodes();
    TestBed.inject(SessionService).endLocally();
    await refresh();
    expect(host.open()).toBe(false);
  });

  it('does not wait for codes once the session has ended: they belong to a user who is gone', async () => {
    const { sheet, host, refresh } = await openWithKey();
    typeInto(sheet(), 'code', '123456');
    click(sheet(), 'Turn on');
    await settle();
    const confirm = http().expectOne(CONFIRM);
    TestBed.inject(SessionService).endLocally();
    expect(confirm.cancelled).toBe(true);
    await refresh();
    expect(host.open()).toBe(false);
  });

  it('offline: the action is disabled and says why', async () => {
    const { sheet, refresh } = await openSheet();
    app.online.set(false);
    await refresh();
    const action = button(sheet(), 'Continue')!;
    expect(action.disabled).toBe(true);
    const reason = document.getElementById(action.getAttribute('aria-describedby')!);
    expect(textOf(reason)).toContain('You are offline.');
  });

  it('keeps password, key and codes in memory only', async () => {
    const { sheet } = await openWithCodes();
    const kept = await keptByBrowser();
    expect(sheet().querySelectorAll('li')).toHaveLength(10);
    for (const secret of ['my password 123', ENROLMENT.secret, RECOVERY_CODES[0]!]) {
      expect(kept).not.toContain(secret);
    }
  });
});
