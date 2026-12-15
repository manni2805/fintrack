import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnIcon } from '@manni2805/pane/icon';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, checkPassword } from './password-policy';

/**
 * The password rules as a checklist below a new-password field (A00, A02, A05, B25): "12 to 128
 * characters" and "Not a common password" – no composition rules (ADR 0012). A met rule gets
 * Pane's `check` icon in `success`, an open one a dash, so the state never depends on colour
 * alone; screen readers hear "(met)" / "(not met)" after each rule.
 *
 * Give it an `id` and name it in the `aria-describedby` of the password input, so the rules are
 * read with the field. The common-password check is the auth slice's job; its result comes in as
 * `common`.
 *
 * ```html
 * <ft-password-rules id="new-password-rules" [password]="password()" [common]="isCommon()" />
 * ```
 */
@Component({
  selector: 'ft-password-rules',
  imports: [PnIcon, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ft-password-rules' },
  template: `
    <ul class="ft-rules t-footnote" *transloco="let t">
      @for (rule of rules(); track rule.key) {
        <li class="ft-rule" [class.ft-rule-met]="rule.met">
          <pn-icon [name]="rule.met ? 'check' : 'minus'" [size]="14" />
          <span class="ft-rule-text">{{ t('auth.passwordRules.' + rule.key, limits) }}</span>
          <!-- A space before and a full stop after the state, so that the rules read as
               sentences when the list describes the password field. -->
          <span class="ft-visually-hidden">
            {{ t(rule.met ? 'auth.passwordRules.met' : 'auth.passwordRules.notMet') }}.&#32;</span
          >
        </li>
      }
    </ul>
  `,
})
export class PasswordRules {
  /** The password as typed. */
  readonly password = input('');
  /** Result of the common-password check: `true` common, `false` not, `null` not checked yet. */
  readonly common = input<boolean | null>(null);

  protected readonly limits = { min: PASSWORD_MIN_LENGTH, max: PASSWORD_MAX_LENGTH };
  protected readonly rules = computed(() => {
    const check = checkPassword(this.password(), this.common());
    return [
      { key: 'length', met: check.length },
      { key: 'notCommon', met: check.notCommon },
    ];
  });
}
