import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ErrorCode } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnCheckbox } from '@manni2805/pane/checkbox';
import { PnEmptyState } from '@manni2805/pane/empty-state';
import { PnTextField } from '@manni2805/pane/text-field';
import { PasswordRules } from '../../building-blocks/password-rules/password-rules';
import { errorFocus } from '../../building-blocks/error-focus/error-focus';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { ApiError } from '../../core/api/api-error';
import { type Message, errorMessage, fieldMessages } from '../../core/api/error-message';
import { SessionService } from '../../core/auth/session.service';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { takeFragmentToken } from './fragment-token';

type State = 'form' | 'done' | 'expired';

/**
 * A04 · New password from a reset link (`/reset-password#token=…`, mailed after a request or created
 * by the instance admin with the CLI; ADRs 0001, 0012). The token is taken from the fragment, which is removed from the
 * address at once. After the reset every session of the user has ended: "Password changed" leads
 * to A03. Unknown, expired and used links look the same: "Link expired".
 */
@Component({
  selector: 'ft-reset-password-page',
  imports: [
    PageHeader,
    PasswordRules,
    PnBanner,
    PnButton,
    PnCheckbox,
    PnEmptyState,
    PnTextField,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="ft-auth" *transloco="let t">
      <ft-page-header [title]="t('auth.reset.title')" (navigate)="signIn()" />
      @switch (state()) {
        @case ('done') {
          <pn-empty-state icon="check-circle" [title]="t('auth.reset.doneTitle')">
            {{ t('auth.reset.doneBody') }}
            <button pnButton pnAction variant="filled" (click)="signIn()">
              {{ t('auth.signIn') }}
            </button>
          </pn-empty-state>
        }
        @case ('expired') {
          <pn-empty-state icon="clock" [title]="t('auth.reset.expiredTitle')">
            {{ t(mailEnabled() ? 'auth.reset.expiredBodyMail' : 'auth.reset.expiredBody') }}
            <button pnButton pnAction variant="tinted" (click)="expiredAction()">
              {{ t(mailEnabled() ? 'auth.reset.requestNew' : 'auth.signIn') }}
            </button>
          </pn-empty-state>
        }
        @default {
          <form class="ft-form" novalidate (submit)="send($event)">
            @let passwordError = errors()['password'];
            <pn-text-field
              name="password"
              icon="lock"
              autocomplete="new-password"
              [type]="showPassword() ? 'text' : 'password'"
              [label]="t('auth.field.newPassword')"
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
              [disabled]="busy()"
            >
              {{ t('auth.reset.submit') }}
            </button>
          </form>
        }
      }
    </main>
  `,
})
export class ResetPasswordPage {
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly token = takeFragmentToken();

  /** With mail an expired link leads to a new request (A04); without, the admin makes one. */
  protected readonly mailEnabled = computed(() => this.session.config()?.mailEnabled === true);
  protected readonly state = signal<State>(this.token ? 'form' : 'expired');
  protected readonly password = signal('');
  protected readonly showPassword = signal(false);
  private readonly focusError = errorFocus();
  protected readonly errors = signal<Record<string, Message>>({});
  protected readonly formError = signal<Message | null>(null);
  protected readonly busy = signal(false);
  protected readonly showBusy = delayedLoading(this.busy, LOADING_DELAY.button);

  protected async send(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || !this.token) return;
    this.busy.set(true);
    this.errors.set({});
    this.formError.set(null);
    try {
      await this.session.resetPassword({ token: this.token, password: this.password() });
      this.password.set('');
      this.state.set('done');
    } catch (error) {
      if (error instanceof ApiError && error.code === ErrorCode.RESET_TOKEN_INVALID) {
        this.state.set('expired');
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

  /** Expired link: request a new one by mail, or sign in (the admin makes a new link). */
  protected expiredAction(): void {
    void this.router.navigateByUrl(this.mailEnabled() ? '/forgot-password' : '/login');
  }

  protected signIn(): void {
    void this.router.navigateByUrl('/login');
  }
}
