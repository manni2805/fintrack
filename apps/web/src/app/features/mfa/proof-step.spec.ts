import { Component, signal } from '@angular/core';
import { ErrorCode, type MfaProofRequest } from '@fintrack/shared';
import { expectBefore, renderStep, setUpStepTest } from '../../../testing/mfa';
import {
  button,
  expectAnnouncedEachTime,
  field,
  fieldOf,
  settle,
  textOf,
  typeInto,
} from '../../../testing/test-app';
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
    typeInto(root, 'currentPassword', 'my password 123');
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
    expect(textOf(root.querySelector('.pn-banner-danger'))).toContain(
      'the administrator of this FinTrack',
    );
    expect(document.activeElement).toBe(button(root, 'Delete'));
  });

  it('says above the fields that there were too many attempts', async () => {
    const { root, refresh, host } = await renderStep(Host);
    host.askCode.set(true);
    await refresh();
    typeInto(root, 'code', '123456');
    host.answer = () => Promise.reject(new ApiError(429, ErrorCode.RATE_LIMITED));
    await sendFrom(root);
    await refresh();
    expect(textOf(root.querySelector('.pn-banner-title'))).toBe('Too many attempts');
    expect(textOf(root.querySelector('.pn-banner-text'))).toBe(
      'Try again later. A recovery code may still work.',
    );
    expectBefore(root, 'pn-banner', 'pn-text-field');
    expect(root.querySelector('.pn-sheet-actions pn-banner')).toBeNull();
    expect(document.activeElement).toBe(button(root, 'Delete'));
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

  it('keeps the password but not a code that is used up', async () => {
    const { root, refresh, host } = await renderStep(Host);
    host.askCode.set(true);
    const text = { key: 'mfa.code.missing', params: {} };
    host.answer = () => Promise.reject(new StepFailure(text, true));
    await refresh();
    typeInto(root, 'code', '123456');
    await refresh();
    await sendFrom(root);
    await refresh();
    expect(root.querySelector('.pn-banner-danger')).not.toBeNull();
    const input = (name: string) => root.querySelector<HTMLInputElement>(`input[name="${name}"]`);
    expect(input('currentPassword')?.value).toBe('my password 123');
    expect(input('code')?.value).toBe('');
    expect(document.activeElement).toBe(input('code'));
  });

  describe('an empty password, which would count as a wrong one', () => {
    const input = (root: HTMLElement, name: string) =>
      root.querySelector<HTMLInputElement>(`input[name="${name}"]`);

    it('is not sent, and gets the focus and the reason', async () => {
      const { root, refresh, host } = await renderStep(Host);
      button(root, 'Delete')!.click();
      await refresh();
      expect(host.proofs).toEqual([]);
      expect(textOf(fieldOf(root, 'currentPassword'))).toContain('Fill in this field.');
      expect(document.activeElement).toBe(input(root, 'currentPassword'));
    });

    it('comes before an empty code, and both say so', async () => {
      const { root, refresh, host } = await renderStep(Host);
      host.askCode.set(true);
      await refresh();
      button(root, 'Delete')!.click();
      await refresh();
      expect(textOf(root)).toContain('Enter the code.');
      expect(document.activeElement).toBe(input(root, 'currentPassword'));

      typeInto(root, 'currentPassword', 'my password 123');
      button(root, 'Delete')!.click();
      await vi.waitFor(() => {
        expect(textOf(root)).not.toContain('Fill in this field.');
        expect(textOf(root)).toContain('Enter the code.');
      });
      expect(document.activeElement).toBe(input(root, 'code'));
      expect(host.proofs).toEqual([]);
    });

    it('is announced every time the button is pressed', async () => {
      const { root } = await renderStep(Host);
      await expectAnnouncedEachTime(
        root,
        'Fill in this field.',
        () => button(root, 'Delete')!.click(),
        'pn-text-field + [role="alert"]',
      );
    });
  });
});
