import { ChangeDetectionStrategy, Component, ElementRef, output, viewChild } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { focusStep } from '../mfa/focus-step';

/** B26 for the administrator: the role has to go to somebody else first, which starts on S30. */
@Component({
  selector: 'ft-administrator-notice',
  imports: [PnBanner, PnButton, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ft-form" *transloco="let t">
      <pn-banner
        id="ft-administrator-notice"
        tone="info"
        [title]="t('profile.deletion.administrator.title')"
        >{{ t('profile.deletion.administrator.body') }}</pn-banner
      >
      <div class="pn-sheet-actions">
        <button
          #action
          pnButton
          variant="filled"
          size="lg"
          block
          type="button"
          aria-describedby="ft-administrator-notice"
          (click)="administration.emit()"
        >
          {{ t('profile.deletion.administrator.action') }}
        </button>
      </div>
    </div>
  `,
})
export class AdministratorNotice {
  /** The administration is to be opened. */
  readonly administration = output();
  private readonly action = viewChild.required<
    ElementRef<HTMLButtonElement>,
    ElementRef<HTMLButtonElement>
  >('action', { read: ElementRef });

  constructor() {
    focusStep(() => this.action().nativeElement);
  }
}
