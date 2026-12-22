import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnButton } from '@manni2805/pane/button';
import { PnCard } from '@manni2805/pane/card';
import { CopyText } from '../mfa/copy-text';
import { focusStep } from '../mfa/focus-step';

/** B34 after the password link was created: the link in full, to be copied now or never. */
@Component({
  selector: 'ft-password-link-step',
  imports: [PnButton, PnCard, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ft-form" *transloco="let t">
      <p class="t-body ft-long-name">{{ t('admin.action.link.give', { name: name() }) }}</p>
      <pn-card class="ft-mfa-key-card ft-link-card">
        <p class="t-body ft-mfa-key">{{ link() }}</p>
        <button
          #copyButton
          pnButton
          variant="tinted"
          block
          icon="copy"
          type="button"
          (click)="copy()"
        >
          {{ t('admin.action.link.copy') }}
        </button>
      </pn-card>
      <p class="t-footnote ft-muted">{{ t('admin.action.link.once') }}</p>
      <div class="pn-sheet-actions">
        <button pnButton variant="filled" size="lg" block type="button" (click)="done.emit()">
          {{ t('common.done') }}
        </button>
      </div>
    </div>
  `,
})
export class PasswordLinkStep {
  readonly name = input.required<string>();
  readonly link = input.required<string>();
  readonly done = output();

  private readonly copyText = inject(CopyText);
  private readonly copyButton = viewChild.required<
    ElementRef<HTMLButtonElement>,
    ElementRef<HTMLButtonElement>
  >('copyButton', {
    read: ElementRef,
  });

  constructor() {
    focusStep(() => this.copyButton().nativeElement);
  }

  protected copy(): void {
    void this.copyText.copy(this.link(), 'admin.action.link.copied');
  }
}
