import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnEmptyState } from '@manni2805/pane/empty-state';
import { PnTextField } from '@manni2805/pane/text-field';
import { errorFocus } from '../../building-blocks/error-focus/error-focus';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { type Message, errorMessage, fieldMessages } from '../../core/api/error-message';
import { SessionService } from '../../core/auth/session.service';
import { Connectivity } from '../../core/network/connectivity';
import { AuthHeader } from './auth-header';

/**
 * A04 · Forgot password. With mail (ADR 0001) the user asks for a reset link by e-mail
 * (`POST /api/auth/password/forgot`); the confirmation reads the same for every address, so it
 * does not tell whether an account exists. Without mail the instance admin creates the link with
 * the CLI, and the page only says whom to ask.
 */
@Component({
  selector: 'ft-forgot-password-page',
  imports: [AuthHeader, PnBanner, PnButton, PnEmptyState, PnTextField, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="ft-auth" *transloco="let t">
      <ft-auth-header [title]="t('auth.forgot.title')" (navigate)="back()">
        @if (mailEnabled() && !sent()) {
          <p class="t-body ft-muted">{{ t('auth.forgot.intro') }}</p>
        }
      </ft-auth-header>
      @if (!mailEnabled()) {
        <pn-empty-state icon="lock" [title]="t('auth.forgot.noMailTitle')">
          {{ t('auth.forgot.noMail') }}
        </pn-empty-state>
      } @else if (sent()) {
        <pn-empty-state icon="mail" [title]="t('auth.forgot.sentTitle')">
          {{ t('auth.forgot.sentBody') }}
          <button pnButton pnAction variant="tinted" (click)="back()">
            {{ t('auth.forgot.backToSignIn') }}
          </button>
        </pn-empty-state>
      } @else {
        @if (!online()) {
          <pn-banner tone="warning">{{ t('auth.offline') }}</pn-banner>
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
            {{ t('auth.forgot.submit') }}
          </button>
        </form>
      }
    </main>
  `,
})
export class ForgotPasswordPage {
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  protected readonly online = inject(Connectivity).online;
  protected readonly mailEnabled = computed(() => this.session.config()?.mailEnabled === true);

  protected readonly email = signal('');
  protected readonly sent = signal(false);
  private readonly focusError = errorFocus();
  protected readonly errors = signal<Record<string, Message>>({});
  protected readonly formError = signal<Message | null>(null);
  protected readonly busy = signal(false);
  protected readonly showBusy = delayedLoading(this.busy, LOADING_DELAY.button);

  protected async send(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy()) return;
    this.busy.set(true);
    this.errors.set({});
    this.formError.set(null);
    try {
      await this.session.requestPasswordReset(this.email());
      this.sent.set(true);
    } catch (error) {
      const fields = fieldMessages(error);
      if (Object.keys(fields).length > 0) this.errors.set(fields);
      else this.formError.set(errorMessage(error));
      this.focusError();
    } finally {
      this.busy.set(false);
    }
  }

  protected back(): void {
    void this.router.navigateByUrl('/login');
  }
}
