import { ChangeDetectionStrategy, Component, input, model, viewChild } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnTextField } from '@manni2805/pane';
import type { Message } from '../../core/api/error-message';

/**
 * The field for a code of the second factor (A06, A07, B29, B30): one field, so pasting, password
 * managers and the browser's one-time code suggestion work. `switchKind()` turns it into the field
 * for a recovery code and back; it is emptied and keeps the focus. The error is also announced,
 * because the field often has the focus already. Pane has no field for one-time codes (candidate).
 */
@Component({
  selector: 'ft-mfa-code-field',
  imports: [PnTextField, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      @let message = error();
      @let text = message ? t(message.key, message.params) : undefined;
      <pn-text-field
        name="code"
        type="text"
        enterkeyhint="go"
        [inputmode]="recovery() ? 'text' : 'numeric'"
        [autocomplete]="recovery() ? 'off' : 'one-time-code'"
        [label]="t(recovery() ? 'mfa.code.recovery' : 'mfa.code.app')"
        [hint]="recovery() ? t('mfa.code.recoveryHint') : undefined"
        [error]="text"
        [(value)]="value"
      />
      <p class="ft-visually-hidden" role="alert">{{ text }}</p>
    </ng-container>
  `,
})
export class MfaCodeField {
  readonly value = model('');
  /** Whether the field asks for a recovery code instead of one of the authenticator app. */
  readonly recovery = model(false);
  readonly error = input<Message>();

  private readonly field = viewChild(PnTextField);

  focus(): void {
    this.field()?.focus();
  }

  switchKind(): void {
    this.recovery.update((recovery) => !recovery);
    this.value.set('');
    this.focus();
  }
}
