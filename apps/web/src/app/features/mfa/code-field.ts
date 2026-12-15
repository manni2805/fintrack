import {
  ChangeDetectionStrategy,
  Component,
  Injector,
  afterNextRender,
  inject,
  input,
  model,
  viewChild,
} from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnCodeField } from '@manni2805/pane/code-field';
import { PnTextField } from '@manni2805/pane/text-field';
import type { Message } from '../../core/api/error-message';

/**
 * The field for a code of the second factor (A06, A07, B29, B30, D02): Pane's `pn-code-field` for
 * the six digits of the authenticator app – it keeps only digits, also of a pasted "123 456", keeps
 * leading zeros and announces an error that appears while it has the focus. `switchKind()` turns it
 * into a `pn-text-field` for a recovery code (letters, so not a code field) and back; it is emptied
 * and gets the focus. A recovery code's error is announced here, because Pane's text field does not
 * (Pane candidate). Nothing is sent by itself (A06): `(completed)` is not used.
 */
@Component({
  selector: 'ft-mfa-code-field',
  imports: [PnCodeField, PnTextField, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      @let message = error();
      @let text = message ? t(message.key, message.params) : undefined;
      @if (recovery()) {
        <pn-text-field
          name="code"
          type="text"
          enterkeyhint="go"
          inputmode="text"
          autocomplete="off"
          [label]="t('mfa.code.recovery')"
          [hint]="t('mfa.code.recoveryHint')"
          [error]="text"
          [(value)]="value"
        />
        <p class="ft-visually-hidden" role="alert">{{ text }}</p>
      } @else {
        <pn-code-field
          name="code"
          enterkeyhint="go"
          [label]="t('mfa.code.app')"
          [error]="text"
          [(value)]="value"
        />
      }
    </ng-container>
  `,
})
export class MfaCodeField {
  readonly value = model('');
  /** Whether the field asks for a recovery code instead of one of the authenticator app. */
  readonly recovery = model(false);
  readonly error = input<Message>();

  private readonly codeField = viewChild(PnCodeField);
  private readonly textField = viewChild(PnTextField);
  private readonly injector = inject(Injector);

  focus(): void {
    (this.codeField() ?? this.textField())?.focus();
  }

  switchKind(): void {
    this.recovery.update((recovery) => !recovery);
    this.value.set('');
    // The other field is there after the next rendering.
    afterNextRender(() => this.focus(), { injector: this.injector });
  }
}
