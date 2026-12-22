import { Component } from '@angular/core';
import { ErrorCode } from '@fintrack/shared';
import {
  ENROLMENT,
  expectBefore,
  expectLabelsToWrap,
  renderStep,
  setUpStepTest,
} from '../../../testing/mfa';
import { button, click, fieldOf, pasteInto, textOf, typeInto } from '../../../testing/test-app';
import { FakeWideQuery } from '../../../testing/wide-layout';
import { QR_MATRIX } from '../../building-blocks/qr-code/qr-code';
import { ApiError } from '../../core/api/api-error';
import { WIDE_LAYOUT_QUERY } from '../../core/layout/wide-layout';
import { MfaAuthenticatorStep } from './authenticator-step';

@Component({
  imports: [MfaAuthenticatorStep],
  template: `<ft-mfa-authenticator-step
    [enrolment]="enrolment"
    submitLabel="Turn on"
    note="All other devices will be signed out."
    [confirm]="confirm"
    ><button ftStepAction type="button">Back</button></ft-mfa-authenticator-step
  >`,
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

  it('shows the key in groups of four on a card with "Copy key", and focuses the heading', async () => {
    const { root } = await renderStep(AuthenticatorHost);
    const card = root.querySelector<HTMLElement>('pn-card')!;
    expect(button(card, 'Copy key')).toBeDefined();
    expect(textOf(card.querySelector('.ft-mfa-key'))).toBe(
      'JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP',
    );
    // Four groups stay together, so a phone never shows a single one on the last line.
    expect([...root.querySelectorAll('.ft-mfa-key > span')].map(textOf)).toEqual([
      'JBSW Y3DP EHPK 3PXP',
      'JBSW Y3DP EHPK 3PXP',
    ]);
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

  it('has room for a second button below the action', async () => {
    const { root } = await renderStep(AuthenticatorHost);
    const actions = [...root.querySelectorAll('.pn-sheet-actions button')];
    expect(actions.map(textOf)).toEqual(['Turn on', 'Back']);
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

  it('shows the waiting time of a 429 above the field', async () => {
    const { root, refresh, host } = await renderStep(AuthenticatorHost);
    host.error = new ApiError(429, ErrorCode.RATE_LIMITED, {}, {}, 120);
    typeInto(root, 'code', '123456');
    click(root, 'Turn on');
    await refresh();
    expect(textOf(root.querySelector('.pn-banner-warning'))).toContain('Try again in 2 minutes.');
    expectBefore(root, 'pn-banner', 'ft-mfa-code-field');
    // The new app has no recovery codes yet.
    expect(textOf(root)).not.toContain('A recovery code may still work.');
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

describe('connecting the authenticator app: the order of key and QR code', () => {
  const matrix = vi.fn(() => Promise.resolve([[true]]));
  const layout = (wide: boolean) => {
    const query = new FakeWideQuery(wide);
    setUpStepTest([
      { provide: WIDE_LAYOUT_QUERY, useValue: query },
      { provide: QR_MATRIX, useValue: matrix },
    ]);
    return query;
  };
  /** What a screen reader and the Tab key meet, in this order. */
  const order = (root: HTMLElement) =>
    [...root.querySelectorAll('ft-qr-code, pn-card, [aria-expanded], pn-code-field')].map(
      (element) => element.localName,
    );
  beforeEach(() => matrix.mockClear());
  afterEach(() => vi.unstubAllGlobals());

  it('below 840 px: the key first, the QR code only on demand', async () => {
    layout(false);
    const { root, refresh } = await renderStep(AuthenticatorHost);
    expect(textOf(root)).toContain(
      'Copy the key and add it to your authenticator app as a new account.',
    );
    expect(textOf(root)).not.toContain('Scan the QR code');
    expect(order(root)).toEqual(['pn-card', 'button', 'pn-code-field']);
    expectLabelsToWrap(root);
    const toggle = button(root, 'Show QR code')!;
    expect(toggle.type).toBe('button');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    const panel = document.getElementById(toggle.getAttribute('aria-controls')!)!;
    expect(panel.hidden).toBe(true);
    // The library is not loaded for a code that nobody looks at.
    expect(matrix).not.toHaveBeenCalled();

    toggle.click();
    await refresh();
    expect(textOf(toggle)).toBe('Hide QR code');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(panel.hidden).toBe(false);
    expect(panel.querySelector('svg')).not.toBeNull();
    expect(matrix).toHaveBeenCalledExactlyOnceWith(ENROLMENT.otpauthUri);
    expect(order(root)).toEqual(['pn-card', 'button', 'ft-qr-code', 'pn-code-field']);

    toggle.click();
    await refresh();
    expect(textOf(toggle)).toBe('Show QR code');
    expect(panel.hidden).toBe(true);
    expect(root.querySelector('ft-qr-code')).toBeNull();
  });

  it('from 840 px: the QR code first, then the key', async () => {
    layout(true);
    const { root } = await renderStep(AuthenticatorHost);
    expect(textOf(root)).toContain('Scan the QR code with your authenticator app.');
    expect(textOf(root)).toContain('Or enter this key by hand:');
    expect(textOf(root)).not.toContain('Copy the key and add it');
    expect(order(root)).toEqual(['ft-qr-code', 'pn-card', 'pn-code-field']);
  });

  it('crossing 840 px keeps the typed code and the focus in its field', async () => {
    const query = layout(true);
    const { root, refresh, host } = await renderStep(AuthenticatorHost);
    typeInto(root, 'code', '1234');
    const input = root.querySelector<HTMLInputElement>('input[name="code"]')!;
    input.focus();
    for (const wide of [false, true]) {
      query.resize(wide);
      await refresh();
      expect(root.querySelector('input[name="code"]')).toBe(input);
      expect(input.value).toBe('1234');
      expect(document.activeElement).toBe(input);
    }
    typeInto(root, 'code', '123456');
    click(root, 'Turn on');
    await refresh();
    expect(host.sent).toEqual(['123456']);
  });
});
