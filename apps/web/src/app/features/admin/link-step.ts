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

/**
 * A link that exists only now, after it was created (B34, B35): what to do with it, the link in full,
 * “Copy link”, which has the focus, and how long it is valid. Whoever shows it forgets it afterwards.
 */
@Component({
  selector: 'ft-link-step',
  imports: [PnButton, PnCard, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ft-form" *transloco="let t">
      <p class="t-body ft-long-name">{{ text() }}</p>
      <pn-card class="ft-mfa-key-card ft-link-card">
        <p class="t-footnote ft-mfa-key">{{ link() }}</p>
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
      <p class="t-footnote ft-muted">{{ validity() }}</p>
      <div class="pn-sheet-actions">
        <button pnButton variant="filled" size="lg" block type="button" (click)="done.emit()">
          {{ t('common.done') }}
        </button>
      </div>
    </div>
  `,
})
export class LinkStep {
  /** Whom to give it to. */
  readonly text = input.required<string>();
  readonly link = input.required<string>();
  /** How long and how often it works. */
  readonly validity = input.required<string>();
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
