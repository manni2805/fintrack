import { ChangeDetectionStrategy, Component, output } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnButton } from '@manni2805/pane/button';
import { PnEmptyState } from '@manni2805/pane/empty-state';

/** “No new accounts” with “Sign in”: A02 without an invitation, A05 with one that gives no account. */
@Component({
  selector: 'ft-no-sign-up',
  imports: [PnButton, PnEmptyState, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ft-form" *transloco="let t">
      <pn-empty-state icon="lock" [title]="t('auth.noSignUp.title')">
        {{ t('auth.noSignUp.body') }}
      </pn-empty-state>
      <button pnButton variant="filled" size="lg" block type="button" (click)="signIn.emit()">
        {{ t('auth.signIn') }}
      </button>
    </div>
  `,
})
export class NoSignUp {
  readonly signIn = output();
}
