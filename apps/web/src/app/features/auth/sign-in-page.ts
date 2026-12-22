import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ErrorCode } from '@fintrack/shared/error-code';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnCheckbox } from '@manni2805/pane/checkbox';
import { PnTextField } from '@manni2805/pane/text-field';
import { EmptyFields, emptyErrors } from '../../building-blocks/error-focus/empty-fields';
import { errorFocus } from '../../building-blocks/error-focus/error-focus';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { hasErrorCode } from '../../core/api/api-error';
import { type Message, errorMessage, fieldMessages } from '../../core/api/error-message';
import { SessionService } from '../../core/auth/session.service';
import { SignInFlow } from '../../core/auth/sign-in-flow';
import { Connectivity } from '../../core/network/connectivity';
import { AuthHeader } from './auth-header';

/**
 * A03 · Sign in with e-mail and password. Wrong credentials get one message that does not say
 * which field is wrong; `429` says how long to wait. An empty field is not sent: an empty password
 * would count as a wrong one. A note says why a user whose sign-in with a second factor ended is
 * here again, or that the user account was deleted (B26). The right password of a deactivated account
 * gets the same note here as after D02.
 */
@Component({
  selector: 'ft-sign-in-page',
  imports: [AuthHeader, PnBanner, PnButton, PnCheckbox, PnTextField, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="ft-auth" *transloco="let t">
      <ft-auth-header [title]="t('auth.signIn')" (navigate)="flow.back()">
        <p class="t-body ft-muted">{{ t('auth.signInPage.intro') }}</p>
      </ft-auth-header>
      @if (!online()) {
        <pn-banner tone="warning">{{ t('auth.offline') }}</pn-banner>
      }
      @if (note(); as note) {
        @if (note === 'deactivated') {
          <pn-banner tone="warning">{{ t(deactivated) }}</pn-banner>
        } @else {
          <pn-banner [tone]="note === 'expired' ? 'warning' : 'info'">{{
            t('auth.signInPage.note.' + note)
          }}</pn-banner>
        }
      }
      <form class="ft-form" novalidate (submit)="send($event)">
        @let emailError = errors()['email'];
        <pn-text-field
          name="email"
          icon="mail"
          type="email"
          autocomplete="username"
          [label]="t('auth.field.email')"
          [placeholder]="t('auth.field.emailPlaceholder')"
          [error]="emailError ? t(emailError.key, emailError.params) : undefined"
          [(value)]="email"
        />
        @let passwordError = errors()['password'];
        <pn-text-field
          name="password"
          icon="lock"
          autocomplete="current-password"
          [type]="showPassword() ? 'text' : 'password'"
          [label]="t('auth.field.password')"
          [error]="passwordError ? t(passwordError.key, passwordError.params) : undefined"
          [(value)]="password"
        />
        @let firstError = emailError ?? passwordError;
        <p class="ft-visually-hidden" role="alert">
          @if (firstError) {
            {{ t(firstError.key, firstError.params) }}
          } @else if (note() === 'deactivated') {
            {{ t(deactivated) }}
          }
        </p>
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
          [disabled]="busy()"
        >
          {{ t('auth.signIn') }}
        </button>
      </form>
      <div class="ft-auth-actions">
        <button pnButton variant="plain" size="lg" block (click)="go('/forgot-password')">
          {{ t('auth.signInPage.forgot') }}
        </button>
        @if (mode() === 'open') {
          <button pnButton variant="plain" size="lg" block (click)="go('/register')">
            {{ t('auth.signInPage.createNew') }}
          </button>
        } @else if (mode(); as closed) {
          <p class="t-footnote ft-muted">{{ t('auth.noSignUp.' + closed) }}</p>
        }
      </div>
    </main>
  `,
})
export class SignInPage {
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  protected readonly flow = inject(SignInFlow);
  protected readonly online = inject(Connectivity).online;
  protected readonly mode = computed(() => this.session.config()?.registrationMode);

  protected readonly deactivated = `errors.code.${ErrorCode.ACCOUNT_DEACTIVATED}`;
  protected readonly note = signal(this.session.takeSignInNote());
  /** After an expired sign-in the address that was just entered. */
  protected readonly email = signal(this.session.takeSignInEmail() ?? '');
  protected readonly password = signal('');
  protected readonly showPassword = signal(false);
  private readonly focusError = errorFocus();
  private readonly empty = new EmptyFields();
  protected readonly errors = signal<Record<string, Message>>({});
  protected readonly formError = signal<Message | null>(null);
  protected readonly busy = signal(false);
  protected readonly showBusy = delayedLoading(this.busy, LOADING_DELAY.button);

  protected async send(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy()) return;
    this.empty.clear();
    this.errors.set({});
    this.formError.set(null);
    this.note.set(null);
    const email = this.email();
    const password = this.password();
    const errors = emptyErrors({ email: email.trim(), password });
    if (this.empty.found(errors, (found) => this.showEmpty(found))) return;
    this.busy.set(true);
    try {
      await this.session.signIn(email, password);
      await this.flow.next();
    } catch (error) {
      if (hasErrorCode(error, ErrorCode.ACCOUNT_DEACTIVATED)) {
        this.note.set('deactivated');
        this.password.set('');
        this.focusError();
        return;
      }
      const fields = fieldMessages(error);
      if (Object.keys(fields).length > 0) this.errors.set(fields);
      else this.formError.set(errorMessage(error));
      this.focusError();
    } finally {
      this.busy.set(false);
    }
  }

  private showEmpty(errors: Record<string, Message>): void {
    this.errors.set(errors);
    this.focusError();
  }

  protected go(url: string): void {
    void this.router.navigateByUrl(url);
  }
}
