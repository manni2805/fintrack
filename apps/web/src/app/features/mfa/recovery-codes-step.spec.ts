import { Component, signal } from '@angular/core';
import {
  RECOVERY_CODES,
  expectLabelsToWrap,
  renderStep,
  setUpStepTest,
} from '../../../testing/mfa';
import { click, textOf } from '../../../testing/test-app';
import { MfaRecoveryCodesStep } from './recovery-codes-step';

@Component({
  imports: [MfaRecoveryCodesStep],
  template: `<ft-mfa-recovery-codes-step [codes]="codes" (saved)="saved.set(true)" />`,
})
class RecoveryCodesHost {
  readonly codes = RECOVERY_CODES;
  readonly saved = signal(false);
}

describe('the recovery codes', () => {
  let app: ReturnType<typeof setUpStepTest>;
  beforeEach(() => (app = setUpStepTest()));
  afterEach(() => vi.unstubAllGlobals());

  it('lists all ten with the note to keep them outside the phone; the heading has the focus', async () => {
    const { root } = await renderStep(RecoveryCodesHost);
    expect([...root.querySelectorAll('li')].map(textOf)).toEqual(RECOVERY_CODES);
    expect(textOf(root.querySelector('pn-banner'))).toContain(
      'Keep these codes outside your phone',
    );
    expect(textOf(document.activeElement)).toBe('Save your recovery codes');
  });

  it('shows them as one list on a card; a code never breaks inside, a label wraps', async () => {
    const { root } = await renderStep(RecoveryCodesHost);
    expectLabelsToWrap(root);
    const lists = root.querySelectorAll('ul');
    expect(lists).toHaveLength(1);
    expect(lists[0]!.closest('pn-card')).not.toBeNull();
    for (const code of root.querySelectorAll('li')) {
      expect(getComputedStyle(code).whiteSpace).toBe('nowrap');
    }
  });

  it('copies them one per line', async () => {
    const { root, refresh } = await renderStep(RecoveryCodesHost);
    click(root, 'Copy');
    await refresh();
    expect(app.writeText).toHaveBeenCalledWith(RECOVERY_CODES.join('\n'));
    expect(app.toast).toHaveBeenCalledWith('Codes copied', { tone: 'success' });
  });

  it('downloads them as a text file made in the browser and frees it afterwards', async () => {
    const { root } = await renderStep(RecoveryCodesHost);
    vi.useFakeTimers();
    const files: Blob[] = [];
    const revoke = vi.fn();
    const links: HTMLAnchorElement[] = [];
    const clicked = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      links.push(this);
    });
    vi.stubGlobal('URL', {
      createObjectURL: (file: Blob) => `blob:test-${files.push(file)}`,
      revokeObjectURL: revoke,
    });
    click(root, 'Download');
    expect(links.map((link) => [link.href, link.download])).toEqual([
      ['blob:test-1', 'fintrack-recovery-codes.txt'],
    ]);
    vi.runAllTimers();
    vi.useRealTimers();
    clicked.mockRestore();
    expect(revoke).toHaveBeenCalledWith('blob:test-1');
    await expect(files[0]!.text()).resolves.toBe(
      ['FinTrack recovery codes', '', ...RECOVERY_CODES, ''].join('\n'),
    );
  });

  it('ends only with "I have saved the codes"; reloading the page asks first', async () => {
    const { root, host } = await renderStep(RecoveryCodesHost);
    const leaving = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leaving);
    expect(leaving.defaultPrevented).toBe(true);
    expect(host.saved()).toBe(false);
    click(root, 'I have saved the codes');
    expect(host.saved()).toBe(true);
  });
});
