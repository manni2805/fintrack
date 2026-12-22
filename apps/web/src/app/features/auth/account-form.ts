import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { ErrorCode } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnCheckbox } from '@manni2805/pane/checkbox';
import { PnTextField } from '@manni2805/pane/text-field';
import { PasswordRules } from '../../building-blocks/password-rules/password-rules';
import { errorFocus } from '../../building-blocks/error-focus/error-focus';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { ApiError } from '../../core/api/api-error';
import { type Message, errorMessage, fieldMessages } from '../../core/api/error-message';
import type { AccountInput } from '../../core/auth/session.service';
import { Connectivity } from '../../core/network/connectivity';

/**
 * The account form of A00 (setup), A02 (sign-up) and A05 (sign-up with an invitation): Name,
 * E-mail, Password with the rules checklist, "Show password" and one primary action. The page
 * passes what happens on submit; this form shows the API's answer – field errors at their fields
 * (an address that is taken or does not match the invitation at the e-mail field), every other
 * error above the button. The input lives in signals of this component only.
 */
@Component({
  selector: 'ft-account-form',
  imports: [PnBanner, PnButton, PnCheckbox, PnTextField, PasswordRules, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="ft-form" novalidate (submit)="send($event)" *transloco="let t">
      @let nameError = errors()['name'];
      <pn-text-field
        name="name"
        icon="user"
        autocomplete="name"
        [label]="t('auth.field.name')"
        [placeholder]="t('auth.field.namePlaceholder')"
        [error]="nameError ? t(nameError.key, nameError.params) : undefined"
        [(value)]="name"
      />
      @let emailError = errors()['email'];
      <pn-text-field
        name="email"
        icon="mail"
        type="email"
        autocomplete="email"
        [label]="t('auth.field.email')"
        [placeholder]="t('auth.field.emailPlaceholder')"
        [error]="emailError ? t(emailError.key, emailError.params) : undefined"
        [(value)]="email"
      />
      @let passwordError = errors()['password'];
      <pn-text-field
        name="password"
        icon="lock"
        autocomplete="new-password"
        [type]="showPassword() ? 'text' : 'password'"
        [label]="t('auth.field.password')"
        [error]="passwordError ? t(passwordError.key, passwordError.params) : undefined"
        [(value)]="password"
      />
      <ft-password-rules [password]="password()" />
      <pn-checkbox name="showPassword" [(checked)]="showPassword">{{
        t('auth.field.showPassword')
      }}</pn-checkbox>
      @if (formError(); as error) {
        <pn-banner tone="danger">{{ t(error.key, error.params) }}</pn-banner>
      }
      <button
        pnButton
        type="submit"
        variant="filled"
        size="lg"
        block
        [loading]="showBusy()"
        [disabled]="busy() || (blockOffline() && !online())"
      >
        {{ submitLabel() }}
      </button>
    </form>
  `,
})
export class AccountForm {
  /** The primary action's text, e.g. "Create account". */
  readonly submitLabel = input.required<string>();
  /** What the page does with the input; a thrown `ApiError` is shown by the form. */
  readonly submit = input.required<(input: AccountInput) => Promise<void>>();
  /** Disables the action offline (A00); elsewhere the error appears after trying (A02, A05). */
  readonly blockOffline = input(false);

  protected readonly name = signal('');
  protected readonly email = signal('');
  protected readonly password = signal('');
  protected readonly showPassword = signal(false);
  private readonly focusError = errorFocus();
  protected readonly errors = signal<Record<string, Message>>({});
  protected readonly formError = signal<Message | null>(null);
  protected readonly busy = signal(false);
  protected readonly showBusy = delayedLoading(this.busy, LOADING_DELAY.button);
  protected readonly online = inject(Connectivity).online;

  protected async send(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy()) return;
    this.busy.set(true);
    this.errors.set({});
    this.formError.set(null);
    try {
      await this.submit()({ name: this.name(), email: this.email(), password: this.password() });
    } catch (error) {
      this.show(error);
      this.focusError();
    } finally {
      this.busy.set(false);
    }
  }

  private show(error: unknown): void {
    if (
      error instanceof ApiError &&
      (error.code === ErrorCode.EMAIL_TAKEN || error.code === ErrorCode.INVITATION_EMAIL_MISMATCH)
    ) {
      this.errors.set({ email: errorMessage(error) });
      return;
    }
    const fields = fieldMessages(error);
    if (Object.keys(fields).length > 0) this.errors.set(fields);
    else this.formError.set(errorMessage(error));
  }
}
