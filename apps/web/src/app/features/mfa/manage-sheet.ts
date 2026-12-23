import { ChangeDetectionStrategy, Component, inject, input, model, output } from '@angular/core';
import {
  ErrorCode,
  type MfaEnrolmentResponse,
  type MfaProofRequest,
  type MfaStatusResponse,
} from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnButton } from '@manni2805/pane/button';
import { PnDialog } from '@manni2805/pane/dialog';
import { PnSheetComponent } from '@manni2805/pane/sheet';
import { PnToast } from '@manni2805/pane/toast';
import { hasErrorCode } from '../../core/api/api-error';
import { type Message, errorMessage } from '../../core/api/error-message';
import { MfaService } from '../../core/auth/mfa.service';
import { MfaAuthenticatorStep } from './authenticator-step';
import { type MfaAction, MfaOverviewStep } from './overview-step';
import { MfaProofStep } from './proof-step';
import { MfaRecoveryCodesStep } from './recovery-codes-step';
import { StepSheet } from './step-sheet';

type State =
  | { kind: 'overview' }
  | { kind: 'proof'; action: MfaAction; reason?: Message }
  | { kind: 'authenticator'; enrolment: MfaEnrolmentResponse };

/** The texts around the password and the code of each action. */
const PROOF_TEXTS: Record<MfaAction, { title: string; text: string; submit: string }> = {
  newCodes: {
    title: 'mfa.manage.newCodes',
    text: 'mfa.manage.newCodesText',
    submit: 'mfa.manage.newCodesSubmit',
  },
  replace: {
    title: 'mfa.manage.replace',
    text: 'mfa.manage.replaceText',
    submit: 'mfa.setUp.continue',
  },
  turnOff: {
    title: 'mfa.manage.turnOffTitle',
    text: 'mfa.manage.turnOffText',
    submit: 'mfa.manage.turnOff',
  },
};

/**
 * B30 · Two-factor sign-in, opened from S15 while it is on (ADR 0024): the state, new recovery
 * codes, another authenticator app, and turning it off after a confirmation. Each action asks for
 * the current password and a code first. The page owns the state and reads it again on `changed`,
 * also because a recovery code used here is gone.
 */
@Component({
  selector: 'ft-mfa-manage-sheet',
  imports: [
    MfaAuthenticatorStep,
    MfaOverviewStep,
    MfaProofStep,
    MfaRecoveryCodesStep,
    PnButton,
    PnSheetComponent,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      @let current = steps.state();
      <pn-sheet [title]="t(title(current))" [open]="open()" (closed)="steps.leave()">
        @if (steps.rendered()) {
          @if (current.kind === 'overview') {
            <ft-mfa-overview-step [status]="status()" (chosen)="choose($event)" />
          } @else if (current.kind === 'proof') {
            @let texts = proofTexts[current.action];
            <ft-mfa-proof-step
              #proof
              askCode
              [destructive]="current.action === 'turnOff'"
              [text]="t(texts.text)"
              [submitLabel]="t(texts.submit)"
              [reason]="current.reason"
              [ask]="current.action === 'turnOff' ? askToTurnOff : undefined"
              [prove]="prove[current.action]"
            >
              <button
                ftProofAction
                pnButton
                variant="plain"
                size="lg"
                block
                type="button"
                [disabled]="proof.busy()"
                (click)="back()"
              >
                {{ t('common.back') }}
              </button>
            </ft-mfa-proof-step>
          } @else if (current.kind === 'authenticator') {
            <ft-mfa-authenticator-step
              #authenticator
              [enrolment]="current.enrolment"
              [submitLabel]="t('mfa.manage.replace')"
              [note]="t('mfa.setUp.othersSignedOut')"
              [confirm]="confirmReplacement"
            >
              <button
                ftStepAction
                pnButton
                variant="plain"
                size="lg"
                block
                type="button"
                [disabled]="authenticator.busy()"
                (click)="back()"
              >
                {{ t('common.back') }}
              </button>
            </ft-mfa-authenticator-step>
          } @else {
            <ft-mfa-recovery-codes-step [codes]="current.codes" (saved)="open.set(false)" />
          }
        }
      </pn-sheet>
    </ng-container>
  `,
})
export class MfaManageSheet {
  readonly open = model(false);
  readonly status = input.required<MfaStatusResponse>();
  /** The state is not what `status` says any more. */
  readonly changed = output();

  private readonly mfa = inject(MfaService);
  private readonly dialog = inject(PnDialog);
  private readonly toast = inject(PnToast);
  private readonly transloco = inject(TranslocoService);
  protected readonly proofTexts = PROOF_TEXTS;
  protected readonly steps = new StepSheet<State>(this.open, { kind: 'overview' });

  /** For the page: leaving it closes the sheet, or asks first while the codes are not saved. */
  mayLeave(): Promise<boolean> {
    return this.steps.leavePage();
  }

  /** For the page: whether `mayLeave()` has to ask. */
  holdsCodes(): Promise<boolean> {
    return this.steps.holdsCodes();
  }

  protected title(state: ReturnType<typeof this.steps.state>): string {
    if (state.kind === 'proof') return PROOF_TEXTS[state.action].title;
    if (state.kind === 'authenticator') return PROOF_TEXTS.replace.title;
    if (state.kind === 'codes') return PROOF_TEXTS.newCodes.title;
    return 'mfa.manage.title';
  }

  protected choose(action: MfaAction): void {
    this.steps.show({ kind: 'proof', action });
  }

  protected back(): void {
    this.steps.show({ kind: 'overview' });
  }

  /** What each action does with password and code. */
  protected readonly prove: Record<MfaAction, (proof: MfaProofRequest) => Promise<void>> = {
    newCodes: (proof) =>
      this.whileEnabled(async () => {
        await this.steps.showCodes(this.mfa.newRecoveryCodes(proof));
        this.changed.emit();
      }),
    replace: (proof) =>
      this.whileEnabled(async () => {
        const enrolment = await this.mfa.startReplacement(proof);
        this.steps.show({ kind: 'authenticator', enrolment });
        this.changed.emit();
      }),
    turnOff: (proof) =>
      this.whileEnabled(async () => {
        try {
          await this.mfa.turnOff(proof);
        } catch (error) {
          if (!hasErrorCode(error, ErrorCode.FORBIDDEN)) throw error;
          // The instance requires it since the state was read: the overview says so.
          this.changed.emit();
          this.back();
          return;
        }
        this.finish('mfa.manage.turnOffDone');
      }),
  };

  protected readonly confirmReplacement = (code: string): Promise<void> =>
    this.whileEnabled(async () => {
      try {
        await this.mfa.confirmReplacement(code);
      } catch (error) {
        if (!hasErrorCode(error, ErrorCode.MFA_ENROLMENT_EXPIRED)) throw error;
        this.steps.show({ kind: 'proof', action: 'replace', reason: errorMessage(error) });
        return;
      }
      this.finish('mfa.manage.replaceDone');
    });

  protected readonly askToTurnOff = (): Promise<boolean> =>
    this.dialog.confirm({
      title: this.transloco.translate('mfa.manage.turnOffAsk'),
      text: this.transloco.translate('mfa.manage.turnOffAskText'),
      confirmLabel: this.transloco.translate('mfa.manage.turnOff'),
      cancelLabel: this.transloco.translate('common.cancel'),
      kind: 'destructive',
    });

  /** Turned off in another tab meanwhile: nothing is left to do here. */
  private async whileEnabled(action: () => Promise<void>): Promise<void> {
    try {
      await action();
    } catch (error) {
      if (!hasErrorCode(error, ErrorCode.MFA_NOT_ENABLED)) throw error;
      const { key, params } = errorMessage(error);
      this.changed.emit();
      this.open.set(false);
      this.toast.show(this.transloco.translate(key, params), { tone: 'danger' });
    }
  }

  private finish(text: string): void {
    this.changed.emit();
    this.open.set(false);
    this.toast.show(this.transloco.translate(text), { tone: 'success' });
  }
}
