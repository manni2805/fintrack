import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import { ErrorCode } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { ApiError } from '../../core/api/api-error';
import { SessionService } from '../../core/auth/session.service';
import { SignInFlow } from '../../core/auth/sign-in-flow';
import { Connectivity } from '../../core/network/connectivity';
import { MfaCodeField } from '../mfa/code-field';
import { focusStep } from '../mfa/focus-step';
import { MfaLimitedBanner } from '../mfa/limited-banner';
import { StepErrors } from '../mfa/step-errors';

/**
 * A06 · Enter code: finishes the sign-in of an account with a second factor (ADR 0024). One field
 * for the code of the authenticator app or, after "Use a recovery code", for a recovery code; it
 * is sent only with "Sign in" or Enter. The code lives in this page only. Leaving the page drops the
 * pending sign-in; once that has expired, A03 asks for the password again and says why.
 */
@Component({
  selector: 'ft-enter-code-page',
  imports: [MfaCodeField, MfaLimitedBanner, PageHeader, PnBanner, PnButton, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="ft-auth" *transloco="let t">
      <ft-page-header [title]="t('auth.code.title')" (navigate)="back()" />
      @if (!online()) {
        <pn-banner tone="warning">{{ t('auth.offline') }}</pn-banner>
      }
      <p class="t-body ft-muted">{{ t(recovery() ? 'auth.code.recovery' : 'auth.code.app') }}</p>
      <form class="ft-form" novalidate (submit)="send($event)">
        <ft-mfa-limited [message]="errors.limited()" [recoveryHelps]="!recovery()" />
        <ft-mfa-code-field
          [error]="errors.fields()['code']"
          [(recovery)]="recovery"
          [(value)]="code"
        />
        @if (errors.form(); as error) {
          <pn-banner tone="danger">{{ t(error.key, error.params) }}</pn-banner>
        }
        <button
          pnButton
          type="submit"
          variant="filled"
          size="lg"
          block
          [loading]="showBusy()"
          [disabled]="busy() || !online()"
        >
          {{ t('auth.signIn') }}
        </button>
      </form>
      <button pnButton variant="plain" size="lg" block type="button" (click)="switchKind()">
        {{ t(recovery() ? 'mfa.code.useApp' : 'mfa.code.useRecovery') }}
      </button>
    </main>
  `,
})
export class EnterCodePage {
  private readonly session = inject(SessionService);
  private readonly flow = inject(SignInFlow);
  private readonly router = inject(Router);
  private readonly field = viewChild(MfaCodeField);
  protected readonly online = inject(Connectivity).online;

  protected readonly code = signal('');
  protected readonly recovery = signal(false);
  protected readonly errors = new StepErrors(true);
  protected readonly busy = signal(false);
  protected readonly showBusy = delayedLoading(this.busy, LOADING_DELAY.button);
  /**
   * The user left the page. An error that comes later moves nobody. A right code still opens the
   * start page: the user is signed in then, and the sign-in pages are not for them any more.
   */
  private left = false;

  constructor() {
    focusStep(() => this.field());
    inject(DestroyRef).onDestroy(() => {
      this.left = true;
      if (this.session.pendingStep() !== null) this.session.dropPendingSignIn();
    });
  }

  protected async send(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || !this.online()) return;
    this.errors.clear();
    if (this.errors.codeMissing(this.code())) {
      this.field()?.focus();
      return;
    }
    this.busy.set(true);
    try {
      await this.session.verifyCode(this.code());
      await this.flow.next();
    } catch (error) {
      if (this.left) return;
      if (error instanceof ApiError && error.code === ErrorCode.MFA_SIGN_IN_EXPIRED) {
        // A03 says why.
        this.back();
        return;
      }
      this.errors.show(error);
      this.field()?.focus();
    } finally {
      this.busy.set(false);
    }
  }

  protected switchKind(): void {
    this.errors.clear();
    this.field()?.switchKind();
  }

  protected back(): void {
    void this.router.navigateByUrl('/login');
  }
}
