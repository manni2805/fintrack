import { Component } from '@angular/core';
import { ErrorCode } from '@fintrack/shared';
import { ENROLMENT, renderStep, setUpStepTest } from '../../../testing/mfa';
import { button, click, fieldOf, pasteInto, textOf, typeInto } from '../../../testing/test-app';
import { ApiError } from '../../core/api/api-error';
import { MfaAuthenticatorStep } from './authenticator-step';

@Component({
  imports: [MfaAuthenticatorStep],
  template: `<ft-mfa-authenticator-step
    [enrolment]="enrolment"
    submitLabel="Turn on"
    note="All other devices will be signed out."
    [confirm]="confirm"
  />`,
})
class AuthenticatorHost {
  readonly enrolment = ENROLMENT;
  readonly sent: string[] = [];
  error: unknown = null;
  readonly confirm = (code: string): Promise<void> => {
    this.sent.push(code);
    return this.error === null ? Promise.resolve() : Promise.reject(this.error as Error);
  };
}

describe('connecting the authenticator app', () => {
  let app: ReturnType<typeof setUpStepTest>;
  beforeEach(() => (app = setUpStepTest()));
  afterEach(() => vi.unstubAllGlobals());

  it('shows the key in groups of four next to the QR code, and focuses the heading', async () => {
    const { root } = await renderStep(AuthenticatorHost);
    expect(textOf(root.querySelector('.ft-mfa-key'))).toBe(
      'JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP',
    );
    // Four groups stay together, so a phone never shows a single one on the last line.
    expect([...root.querySelectorAll('.ft-mfa-key > span')].map(textOf)).toEqual([
      'JBSW Y3DP EHPK 3PXP',
      'JBSW Y3DP EHPK 3PXP',
    ]);
    expect(root.querySelector('ft-qr-code')).not.toBeNull();
    expect(textOf(root)).toContain('All other devices will be signed out.');
    expect(textOf(document.activeElement)).toBe('Connect your authenticator app');
    // Focused by script only, nobody can operate it: no ring.
    expect(getComputedStyle(document.activeElement!).outlineStyle).toBe('none');
  });

  it('asks for the code with a numeric keyboard and the one-time code suggestion', async () => {
    const { root } = await renderStep(AuthenticatorHost);
    const input = root.querySelector<HTMLInputElement>('pn-code-field input[name="code"]')!;
    expect(input.type).toBe('text');
    expect(input.inputMode).toBe('numeric');
    expect(input.autocomplete).toBe('one-time-code');
    expect(textOf(fieldOf(root, 'code'))).toContain('6-digit code');
  });

  it('copies the key without spaces', async () => {
    const { root, refresh } = await renderStep(AuthenticatorHost);
    click(root, 'Copy key');
    await refresh();
    expect(app.writeText).toHaveBeenCalledWith(ENROLMENT.secret);
    expect(app.toast).toHaveBeenCalledWith('Key copied', { tone: 'success' });
  });

  it('says so when copying is not possible', async () => {
    app.writeText.mockRejectedValueOnce(new Error('not allowed'));
    const { root, refresh } = await renderStep(AuthenticatorHost);
    click(root, 'Copy key');
    await refresh();
    expect(app.toast).toHaveBeenCalledWith(
      'Copying didn’t work. Select the text and copy it yourself.',
      { tone: 'warning' },
    );
  });

  it('hands the code over only when the form is sent', async () => {
    const { root, refresh, host } = await renderStep(AuthenticatorHost);
    typeInto(root, 'code', '123456');
    await refresh();
    expect(host.sent).toEqual([]);
    typeInto(root, 'code', '123456');
    click(root, 'Turn on');
    await refresh();
    expect(host.sent).toEqual(['123456']);
  });

  it.each([
    ['a pasted “123 456” as six digits', '123 456', '123456'],
    ['a leading zero', '012 345', '012345'],
  ])('hands over %s', async (_, pasted, sent) => {
    const { root, refresh, host } = await renderStep(AuthenticatorHost);
    pasteInto(root, 'code', pasted);
    await refresh();
    expect(root.querySelector<HTMLInputElement>('input[name="code"]')!.value).toBe(sent);
    click(root, 'Turn on');
    await refresh();
    expect(host.sent).toEqual([sent]);
  });

  it('shows a wrong code at the field, announces it and focuses the field', async () => {
    const { root, refresh, host } = await renderStep(AuthenticatorHost);
    host.error = new ApiError(
      400,
      ErrorCode.VALIDATION_FAILED,
      {},
      {
        code: { code: 'MFA_CODE_INVALID', params: {} },
      },
    );
    typeInto(root, 'code', '000000');
    click(root, 'Turn on');
    await refresh();
    const text = 'The code is wrong, has expired or was already used.';
    expect(textOf(fieldOf(root, 'code'))).toContain(text);
    // Announced once, by Pane's code field.
    const alerts = [...root.querySelectorAll('[role="alert"]')].map(textOf).filter(Boolean);
    expect(alerts).toEqual([text]);
    expect(textOf(root.querySelector('pn-code-field .pn-field-alert'))).toBe(text);
    expect(document.activeElement).toBe(root.querySelector('input[name="code"]'));
  });

  it('shows the waiting time of a 429 above the button', async () => {
    const { root, refresh, host } = await renderStep(AuthenticatorHost);
    host.error = new ApiError(429, ErrorCode.RATE_LIMITED, {}, {}, 120);
    typeInto(root, 'code', '123456');
    click(root, 'Turn on');
    await refresh();
    expect(textOf(root.querySelector('pn-banner'))).toContain('Try again in 2 minutes.');
  });

  it('offline: the action is disabled and says why', async () => {
    app.online.set(false);
    const { root, host } = await renderStep(AuthenticatorHost);
    const action = button(root, 'Turn on')!;
    expect(action.disabled).toBe(true);
    const reason = document.getElementById(action.getAttribute('aria-describedby')!);
    expect(textOf(reason)).toContain('You are offline.');
    root.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(host.sent).toEqual([]);
  });
});
