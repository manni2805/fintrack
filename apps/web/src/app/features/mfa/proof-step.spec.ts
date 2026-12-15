import { Component, signal } from '@angular/core';
import { ErrorCode, type MfaProofRequest } from '@fintrack/shared';
import { renderStep, setUpStepTest } from '../../../testing/mfa';
import { button, click, field, settle, textOf, typeInto } from '../../../testing/test-app';
import { ApiError } from '../../core/api/api-error';
import { MfaProofStep } from './proof-step';
import { StepFailure } from './step-errors';

@Component({
  imports: [MfaProofStep],
  template: `
    <ft-mfa-proof-step
      destructive
      [focusFirst]="false"
      [askCode]="askCode()"
      text="This happens:"
      submitLabel="Delete"
      [prove]="prove"
    >
      <ul ftProofDetails>
        <li>Everything goes</li>
      </ul>
      <button ftProofAction type="button">Keep</button>
    </ft-mfa-proof-step>
  `,
})
class Host {
  readonly askCode = signal(false);
  answer: () => Promise<void> = () => Promise.resolve();
  readonly prove = (proof: MfaProofRequest) => {
    this.proofs.push(proof);
    return this.answer();
  };
  readonly proofs: MfaProofRequest[] = [];
}

describe('password and code step', () => {
  beforeEach(() => setUpStepTest());
  afterEach(() => vi.unstubAllGlobals());

  /** Sends the form; as in a browser, the button loses the focus once it is disabled. */
  async function sendFrom(root: HTMLElement) {
    const submit = button(root, 'Delete')!;
    submit.focus();
    submit.click();
    submit.blur();
    await settle();
  }

  it('has room for details below the text and for a second button at the bottom edge', async () => {
    const { root } = await renderStep(Host);
    const list = root.querySelector('ul')!;
    expect(textOf(list.previousElementSibling)).toBe('This happens:');
    const buttons = [...root.querySelectorAll('.pn-sheet-actions button')];
    expect(buttons.map(textOf)).toEqual(['Delete', 'Keep']);
    expect(buttons[0]?.classList).toContain('pn-btn-destructive');
  });

  it('leaves the focus where it is if there is something to read first', async () => {
    const { root } = await renderStep(Host);
    expect(root.contains(document.activeElement)).toBe(false);
  });

  it('gives the focus back to the button when the failure is at no field', async () => {
    const { root, refresh, host } = await renderStep(Host);
    host.answer = () => Promise.reject(new ApiError(409, ErrorCode.LAST_INSTANCE_ADMIN));
    await sendFrom(root);
    await refresh();
    expect(textOf(root.querySelector('.pn-banner-danger'))).toContain('only administrator');
    expect(document.activeElement).toBe(button(root, 'Delete'));
  });

  it('leaves the focus in the field from which the form was sent', async () => {
    const { root, refresh, host } = await renderStep(Host);
    host.answer = () => Promise.reject(new ApiError(409, ErrorCode.LAST_INSTANCE_ADMIN));
    const password = root.querySelector<HTMLInputElement>('input[name="currentPassword"]')!;
    password.focus();
    click(root, 'Delete');
    await refresh();
    expect(document.activeElement).toBe(password);
  });

  it('shows the text a failure brings along', async () => {
    const { root, refresh, host } = await renderStep(Host);
    host.answer = () => Promise.reject(new StepFailure({ key: 'mfa.code.missing', params: {} }));
    await sendFrom(root);
    await refresh();
    expect(textOf(root.querySelector('.pn-banner-danger'))).toBe('Enter the code.');
  });

  it('asks for a code that only the API knew to be needed', async () => {
    const { root, refresh, host } = await renderStep(Host);
    typeInto(root, 'currentPassword', 'my password 123');
    host.answer = () => {
      host.askCode.set(true);
      const errors = { code: field('IS_STRING') };
      return Promise.reject(new ApiError(400, ErrorCode.VALIDATION_FAILED, {}, errors));
    };
    await sendFrom(root);
    await refresh();
    const code = root.querySelector<HTMLInputElement>('input[name="code"]');
    expect(textOf(code?.closest('pn-code-field'))).toContain('Enter the code.');
    expect(document.activeElement).toBe(code);
    const password = root.querySelector<HTMLInputElement>('input[name="currentPassword"]');
    expect(password?.value).toBe('my password 123');
  });
});
