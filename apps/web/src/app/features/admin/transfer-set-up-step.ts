import { ChangeDetectionStrategy, Component, ElementRef, output, viewChild } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { focusStep } from '../mfa/focus-step';

/** B38 for an administrator without a second factor: it has to be set up first (B29). */
@Component({
  selector: 'ft-transfer-set-up-step',
  imports: [PnBanner, PnButton, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ft-form" *transloco="let t">
      <pn-banner id="ft-transfer-set-up" tone="warning" [title]="t('admin.transfer.setUp.title')">{{
        t('admin.transfer.setUp.body')
      }}</pn-banner>
      <div class="pn-sheet-actions">
        <button
          #action
          pnButton
          variant="filled"
          size="lg"
          block
          type="button"
          aria-describedby="ft-transfer-set-up"
          (click)="setUp.emit()"
        >
          {{ t('admin.transfer.setUp.action') }}
        </button>
      </div>
    </div>
  `,
})
export class TransferSetUpStep {
  readonly setUp = output();
  private readonly action = viewChild.required<
    ElementRef<HTMLButtonElement>,
    ElementRef<HTMLButtonElement>
  >('action', { read: ElementRef });

  constructor() {
    focusStep(() => this.action().nativeElement);
  }
}
