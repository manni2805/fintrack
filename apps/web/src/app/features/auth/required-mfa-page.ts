import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import { ErrorCode, type MfaEnrolmentResponse } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { ApiError } from '../../core/api/api-error';
import { type Message, errorMessage } from '../../core/api/error-message';
import { MfaService } from '../../core/auth/mfa.service';
import { SessionService } from '../../core/auth/session.service';
import { SignInFlow } from '../../core/auth/sign-in-flow';
import type { AsksBeforeLeaving } from '../../core/routing/may-leave.guard';
import { MfaAuthenticatorStep } from '../mfa/authenticator-step';
import { LeaveCodes } from '../mfa/leave-codes';
import { MfaRecoveryCodesStep } from '../mfa/recovery-codes-step';

type State =
  | { kind: 'loading' }
  | { kind: 'failed'; message: Message }
  | { kind: 'authenticator'; enrolment: MfaEnrolmentResponse }
  | { kind: 'codes'; codes: string[] };

/**
 * A07 · Set up two-factor sign-in (required): an instance with `AUTH_LOCAL_MFA=required` lets an
 * account without a second factor in only after setting one up (ADR 0024). The steps are those of
 * B29, without the password that was entered a moment ago. The first right code already signs in on
 * the server, so the new session is read while the recovery codes are shown; the page is left only
 * with "I have saved the codes" or after a question. Key and codes live in `state` only.
 */
@Component({
  selector: 'ft-required-mfa-page',
  imports: [
    MfaAuthenticatorStep,
    MfaRecoveryCodesStep,
    PageHeader,
    PnBanner,
    PnButton,
    PnSkeleton,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="ft-auth" *transloco="let t">
      @let current = state();
      <ft-page-header
        [title]="t('mfa.manage.title')"
        [back]="current.kind !== 'codes'"
        (navigate)="back()"
      />
      @if (current.kind !== 'codes') {
        <p class="t-body ft-muted">{{ t('mfa.setUp.required') }}</p>
      }
      @switch (current.kind) {
        @case ('loading') {
          <div [attr.aria-busy]="true">
            @if (skeleton()) {
              <pn-skeleton variant="block" height="208" />
            }
          </div>
        }
        @case ('failed') {
          @if (current.kind === 'failed') {
            <pn-banner tone="danger">{{
              t(current.message.key, current.message.params)
            }}</pn-banner>
            <button pnButton variant="filled" size="lg" block type="button" (click)="start()">
              {{ t('mfa.setUp.startAgain') }}
            </button>
          }
        }
        @case ('authenticator') {
          @if (current.kind === 'authenticator') {
            <ft-mfa-authenticator-step
              [level]="2"
              [enrolment]="current.enrolment"
              [submitLabel]="t('mfa.setUp.turnOn')"
              [note]="t('mfa.setUp.othersSignedOut')"
              [confirm]="confirm"
            />
          }
        }
        @case ('codes') {
          @if (current.kind === 'codes') {
            <ft-mfa-recovery-codes-step
              [level]="2"
              [codes]="current.codes"
              [busy]="finishing()"
              (saved)="finish()"
            >
              @if (error(); as message) {
                <pn-banner tone="danger">{{ t(message.key, message.params) }}</pn-banner>
              }
            </ft-mfa-recovery-codes-step>
          }
        }
      }
    </main>
  `,
})
export class RequiredMfaPage implements AsksBeforeLeaving {
  private readonly mfa = inject(MfaService);
  private readonly session = inject(SessionService);
  private readonly flow = inject(SignInFlow);
  private readonly router = inject(Router);
  private readonly leaveCodes = inject(LeaveCodes);

  protected readonly state = signal<State>({ kind: 'loading' });
  protected readonly skeleton = delayedLoading(computed(() => this.state().kind === 'loading'));
  protected readonly finishing = signal(false);
  protected readonly error = signal<Message | null>(null);
  /** The codes are saved, or the user chose to leave without them. */
  private released = false;
  private left = false;
  private codesOnTheWay: Promise<void> = Promise.resolve();

  constructor() {
    void this.start();
    inject(DestroyRef).onDestroy(() => {
      this.left = true;
      if (this.session.pendingStep() !== null) this.session.dropPendingSignIn();
    });
  }

  /** Asks for a key; "Start again" asks for a new one. */
  protected async start(): Promise<void> {
    this.state.set({ kind: 'loading' });
    try {
      const enrolment = await this.mfa.startRequiredEnrolment();
      this.state.set({ kind: 'authenticator', enrolment });
    } catch (error) {
      if (!this.ended()) this.state.set({ kind: 'failed', message: errorMessage(error) });
    }
  }

  protected readonly confirm = async (code: string): Promise<void> => {
    const shown = this.mfa
      .confirmRequiredEnrolment(code)
      .then((codes) => this.state.set({ kind: 'codes', codes }));
    this.codesOnTheWay = shown.catch(() => undefined);
    try {
      await shown;
    } catch (error) {
      if (this.ended()) return;
      if (error instanceof ApiError && error.code === ErrorCode.MFA_ENROLMENT_EXPIRED) {
        this.state.set({ kind: 'failed', message: errorMessage(error) });
        return;
      }
      throw error;
    }
    // Signed in from here on. If reading the session fails now, finish() tries again.
    await this.session.completeSignIn().catch(() => undefined);
  };

  protected async finish(): Promise<void> {
    if (this.finishing()) return;
    this.finishing.set(true);
    this.error.set(null);
    try {
      if (this.session.user() === null) await this.session.completeSignIn();
      this.released = true;
      await this.flow.next();
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.finishing.set(false);
    }
  }

  /** Waits for codes on their way: they exist only in that answer, and the user is signed in then. */
  async mayLeave(): Promise<boolean> {
    await this.codesOnTheWay;
    if (this.released || this.state().kind !== 'codes') return true;
    // Remembered, because a redirect (A03 leads a signed-in user on) asks the guard once more.
    this.released = await this.leaveCodes.confirm();
    return this.released;
  }

  protected back(): void {
    void this.router.navigateByUrl('/login');
  }

  /**
   * The pending sign-in ended (expired, or set up elsewhere): A03 says why. Somebody who has left the
   * page meanwhile stays where they are.
   */
  private ended(): boolean {
    if (this.left) return true;
    if (this.session.pendingStep() !== null) return false;
    this.back();
    return true;
  }
}
