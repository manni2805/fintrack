import { ChangeDetectionStrategy, Component, inject, model, output } from '@angular/core';
import { ErrorCode, type MfaEnrolmentResponse, type MfaProofRequest } from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnSheetComponent, PnToast } from '@manni2805/pane';
import { ApiError } from '../../core/api/api-error';
import { type Message, errorMessage } from '../../core/api/error-message';
import { MfaService } from '../../core/auth/mfa.service';
import { MfaAuthenticatorStep } from './authenticator-step';
import { MfaProofStep } from './proof-step';
import { MfaRecoveryCodesStep } from './recovery-codes-step';
import { StepSheet } from './step-sheet';

type State =
  | { kind: 'password'; reason?: Message }
  | { kind: 'authenticator'; enrolment: MfaEnrolmentResponse };

/**
 * B29 · Set up two-factor sign-in, opened from S15: the current password, then QR code, key and
 * the first code, then the recovery codes (ADR 0024). It counts only after the first right code;
 * closing before that changes nothing. A key that was not confirmed in time leads back to the
 * password. The codes are left only with "I have saved the codes" or after a question.
 */
@Component({
  selector: 'ft-mfa-set-up-sheet',
  imports: [
    MfaAuthenticatorStep,
    MfaProofStep,
    MfaRecoveryCodesStep,
    PnSheetComponent,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <pn-sheet
      [title]="t('mfa.setUp.title')"
      [open]="open()"
      (closed)="steps.leave()"
      *transloco="let t"
    >
      @if (steps.rendered()) {
        @let current = steps.state();
        @switch (current.kind) {
          @case ('password') {
            @if (current.kind === 'password') {
              <ft-mfa-proof-step
                [text]="t('mfa.setUp.intro')"
                [submitLabel]="t('mfa.setUp.continue')"
                [reason]="current.reason"
                [prove]="start"
              />
            }
          }
          @case ('authenticator') {
            @if (current.kind === 'authenticator') {
              <ft-mfa-authenticator-step
                [enrolment]="current.enrolment"
                [submitLabel]="t('mfa.setUp.turnOn')"
                [note]="t('mfa.setUp.othersSignedOut')"
                [confirm]="confirm"
              />
            }
          }
          @case ('codes') {
            @if (current.kind === 'codes') {
              <ft-mfa-recovery-codes-step [codes]="current.codes" (saved)="finish()" />
            }
          }
        }
      }
    </pn-sheet>
  `,
})
export class MfaSetUpSheet {
  readonly open = model(false);
  /** The second factor is on now, or turned out to be: the page reads the state again. */
  readonly changed = output();

  private readonly mfa = inject(MfaService);
  private readonly toast = inject(PnToast);
  private readonly transloco = inject(TranslocoService);
  protected readonly steps = new StepSheet<State>(this.open, { kind: 'password' });

  /** For the page: leaving it closes the sheet, or asks first while the codes are not saved. */
  mayLeave(): Promise<boolean> {
    return this.steps.leave();
  }

  protected readonly start = async ({ currentPassword }: MfaProofRequest): Promise<void> => {
    try {
      const enrolment = await this.mfa.startEnrolment(currentPassword);
      this.steps.show({ kind: 'authenticator', enrolment });
    } catch (error) {
      if (hasCode(error, ErrorCode.MFA_ALREADY_ENABLED)) this.changed.emit();
      throw error;
    }
  };

  protected readonly confirm = async (code: string): Promise<void> => {
    try {
      this.steps.showCodes(await this.mfa.confirmEnrolment(code));
      this.changed.emit();
    } catch (error) {
      if (!hasCode(error, ErrorCode.MFA_ENROLMENT_EXPIRED)) throw error;
      this.steps.show({ kind: 'password', reason: errorMessage(error) });
    }
  };

  protected finish(): void {
    this.open.set(false);
    this.toast.show(this.transloco.translate('mfa.setUp.done'), { tone: 'success' });
  }
}

const hasCode = (error: unknown, code: ErrorCode): boolean =>
  error instanceof ApiError && error.code === code;
