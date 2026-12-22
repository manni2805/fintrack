import {
  ChangeDetectionStrategy,
  Component,
  booleanAttribute,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import type { MfaProofRequest } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnCheckbox } from '@manni2805/pane/checkbox';
import { PnSheetOffline } from '@manni2805/pane/sheet';
import { PnTextField } from '@manni2805/pane/text-field';
import { errorFocus } from '../../building-blocks/error-focus/error-focus';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import type { Message } from '../../core/api/error-message';
import { Connectivity } from '../../core/network/connectivity';
import { MfaCodeField } from './code-field';
import { focusStep } from './focus-step';
import { MfaLimitedBanner } from './limited-banner';
import { StepErrors, StepFailure } from './step-errors';

let nextId = 0;

/**
 * Proving who sits here before the second factor changes or the account goes (B26): the current
 * password with "Show password" (B29) and, with `askCode`, a code of the authenticator app or a
 * recovery code (B30). The parent passes what happens with it; a thrown `ApiError` or
 * `StepFailure` is shown here. Further buttons go into the content, above the bottom edge that only
 * the primary action keeps, or with `ftProofAction` below that action; `ftProofSubject` is the place
 * for whom it is about above the text, `ftProofDetails` for more below it. Password and code live in this step only.
 */
@Component({
  selector: 'ft-mfa-proof-step',
  imports: [
    MfaCodeField,
    MfaLimitedBanner,
    PnBanner,
    PnButton,
    PnCheckbox,
    PnSheetOffline,
    PnTextField,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="ft-form" novalidate (submit)="send($event)" *transloco="let t">
      <ng-content select="[ftProofSubject]" />
      <p class="t-body">{{ text() }}</p>
      <ng-content select="[ftProofDetails]" />
      <ft-mfa-limited [message]="errors.limited()" [recoveryHelps]="askCode() && !recovery()" />
      @let passwordError = errors.fields()['currentPassword'];
      <pn-text-field
        #passwordField
        name="currentPassword"
        autocomplete="current-password"
        [type]="showPassword() ? 'text' : 'password'"
        [label]="t('auth.field.currentPassword')"
        [error]="passwordError ? t(passwordError.key, passwordError.params) : undefined"
        [(value)]="password"
      />
      <p class="ft-visually-hidden" role="alert">
        {{ passwordError ? t(passwordError.key, passwordError.params) : '' }}
      </p>
      <pn-checkbox name="showPassword" [(checked)]="showPassword">{{
        t('auth.field.showPassword')
      }}</pn-checkbox>
      @if (askCode()) {
        <ft-mfa-code-field
          [error]="errors.fields()['code']"
          [(recovery)]="recovery"
          [(value)]="code"
        />
        <button pnButton variant="plain" block type="button" (click)="switchKind()">
          {{ t(recovery() ? 'mfa.code.useApp' : 'mfa.code.useRecovery') }}
        </button>
      }
      <ng-content />
      <div class="pn-sheet-actions">
        @if (!online()) {
          <p pnSheetOffline [id]="offlineId">{{ t('offline.sheetHint') }}</p>
        }
        @if (banner(); as message) {
          <pn-banner tone="danger">{{ t(message.key, message.params) }}</pn-banner>
        }
        <button
          pnButton
          type="submit"
          [variant]="destructive() ? 'destructive' : 'filled'"
          size="lg"
          block
          [loading]="showBusy()"
          [disabled]="busy() || !online()"
          [attr.aria-describedby]="online() ? null : offlineId"
        >
          {{ submitLabel() }}
        </button>
        <ng-content select="[ftProofAction]" />
      </div>
    </form>
  `,
})
export class MfaProofStep {
  readonly text = input.required<string>();
  readonly submitLabel = input.required<string>();
  /** Whether a code is asked for too. */
  readonly askCode = input(false, { transform: booleanAttribute });
  /** The step deletes something for good or turns the protection off. */
  readonly destructive = input(false, { transform: booleanAttribute });
  /** Off if there is something to read before the first field. */
  readonly focusFirst = input(true, { transform: booleanAttribute });
  /** A question before anything is sent; `false`: stay here. */
  readonly ask = input<() => Promise<boolean>>();
  /** What happens with the proof; a thrown `ApiError` is shown by this step. */
  readonly prove = input.required<(proof: MfaProofRequest) => Promise<void>>();
  /** Why the user is here again, shown until the next try. */
  readonly reason = input<Message>();

  protected readonly online = inject(Connectivity).online;
  protected readonly offlineId = `ft-mfa-proof-offline-${++nextId}`;
  private readonly focusError = errorFocus();
  private readonly passwordField = viewChild<PnTextField>('passwordField');
  private readonly codeField = viewChild(MfaCodeField);

  protected readonly password = signal('');
  protected readonly code = signal('');
  protected readonly recovery = signal(false);
  protected readonly showPassword = signal(false);
  protected readonly errors = new StepErrors(true);
  private readonly tried = signal(false);
  protected readonly banner = computed(
    () => this.errors.form() ?? (this.tried() ? undefined : this.reason()),
  );
  readonly busy = signal(false);
  protected readonly showBusy = delayedLoading(this.busy, LOADING_DELAY.button);

  constructor() {
    focusStep(() => (this.focusFirst() ? this.passwordField() : undefined));
  }

  protected async send(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || !this.online()) return;
    this.errors.clear();
    this.tried.set(true);
    const password = this.password();
    if (this.errors.proofMissing(password, this.askCode() ? this.code() : null)) {
      if (password === '') this.passwordField()?.focus();
      else this.codeField()?.focus();
      return;
    }
    const ask = this.ask();
    if (ask && !(await ask())) return;
    this.busy.set(true);
    try {
      await this.prove()({ currentPassword: password, code: this.code() });
    } catch (error) {
      this.errors.show(error);
      const codeUsed = error instanceof StepFailure && error.codeUsed;
      if (codeUsed) this.code.set('');
      const { currentPassword, code } = this.errors.fields();
      if (currentPassword) this.passwordField()?.focus();
      else if ((code || codeUsed) && this.codeField()) this.codeField()?.focus();
      // A code field that the API has just asked for, or the button.
      else this.focusError();
    } finally {
      this.busy.set(false);
    }
  }

  /** For a parent whose `ask` was answered with “Cancel”. */
  focusPassword(): void {
    this.passwordField()?.focus();
  }

  protected switchKind(): void {
    this.errors.clear();
    this.codeField()?.switchKind();
  }
}
