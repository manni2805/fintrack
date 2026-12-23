import {
  ChangeDetectionStrategy,
  Component,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { ErrorCode } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { ApiError } from '../../core/api/api-error';
import { ReloginService } from '../../core/auth/relogin.service';
import { MfaCodeField } from '../mfa/code-field';
import { focusStep } from '../mfa/focus-step';
import { MfaLimitedBanner } from '../mfa/limited-banner';
import { StepErrors } from '../mfa/step-errors';

/**
 * The second step of D02 for an account with a second factor (ADR 0024): the code of the
 * authenticator app or a recovery code. It sits in the dialog's form, whose submit – "Sign in" or
 * Enter – calls `submit()`. Loaded only when a
 * code is asked for, so the dialog's own chunk stays small. The code lives in this step
 * only and is gone with it.
 */
@Component({
  selector: 'ft-relogin-code-step',
  imports: [MfaCodeField, MfaLimitedBanner, PnBanner, PnButton, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ft-form ft-relogin-form" *transloco="let t">
      <p class="t-subhead ft-muted">
        {{ t(recovery() ? 'auth.code.recovery' : 'auth.code.app') }}
      </p>
      <ft-mfa-limited [message]="errors.limited()" [recoveryHelps]="!recovery()" />
      <ft-mfa-code-field
        [error]="errors.fields()['code']"
        [(recovery)]="recovery"
        [(value)]="code"
      />
      @if (errors.form(); as error) {
        <pn-banner tone="danger">{{ t(error.key, error.params) }}</pn-banner>
      }
      <button pnButton variant="plain" block type="button" (click)="switchKind()">
        {{ t(recovery() ? 'mfa.code.useApp' : 'mfa.code.useRecovery') }}
      </button>
    </div>
  `,
})
export class ReloginCodeStep {
  /** The sign-in ended before the right code: the dialog asks for the password again. */
  readonly expired = output<unknown>();

  private readonly relogin = inject(ReloginService);
  private readonly field = viewChild(MfaCodeField);
  protected readonly code = signal('');
  protected readonly recovery = signal(false);
  protected readonly errors = new StepErrors(true);
  /** The code is being checked. */
  busy = false;

  constructor() {
    focusStep(() => this.field());
  }

  async submit(): Promise<void> {
    if (this.busy) return;
    this.errors.clear();
    if (this.errors.codeMissing(this.code())) {
      this.field()?.focus();
      return;
    }
    this.busy = true;
    try {
      await this.relogin.verifyCode(this.code());
    } catch (error) {
      if (error instanceof ApiError && error.code === ErrorCode.MFA_SIGN_IN_EXPIRED) {
        this.expired.emit(error);
        return;
      }
      this.errors.show(error);
      this.field()?.focus();
    } finally {
      this.busy = false;
    }
  }

  protected switchKind(): void {
    this.errors.clear();
    this.field()?.switchKind();
  }
}
