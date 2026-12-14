import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import type { MfaProofRequest } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner, PnButton, PnCheckbox, PnSheetOffline, PnTextField } from '@manni2805/pane';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import type { Message } from '../../core/api/error-message';
import { Connectivity } from '../../core/network/connectivity';
import { focusStep } from './focus-step';
import { StepErrors } from './step-errors';

let nextId = 0;

/**
 * Proving who sits here before the second factor is set up (B29): the current password with "Show
 * password" and the primary action. The parent passes what happens with it; a thrown `ApiError` is
 * shown here. Further buttons go into the content. The password lives in this step only.
 */
@Component({
  selector: 'ft-mfa-proof-step',
  imports: [PnBanner, PnButton, PnCheckbox, PnSheetOffline, PnTextField, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="ft-form" novalidate (submit)="send($event)" *transloco="let t">
      <p class="t-body">{{ text() }}</p>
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
      <pn-checkbox name="showPassword" [(checked)]="showPassword">{{
        t('auth.field.showPassword')
      }}</pn-checkbox>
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
          variant="filled"
          size="lg"
          block
          [loading]="showBusy()"
          [disabled]="busy() || !online()"
          [attr.aria-describedby]="online() ? null : offlineId"
        >
          {{ submitLabel() }}
        </button>
        <ng-content />
      </div>
    </form>
  `,
})
export class MfaProofStep {
  readonly text = input.required<string>();
  readonly submitLabel = input.required<string>();
  /** What happens with the proof; a thrown `ApiError` is shown by this step. */
  readonly prove = input.required<(proof: MfaProofRequest) => Promise<void>>();
  /** Why the user is here again, shown until the next try. */
  readonly reason = input<Message>();

  protected readonly online = inject(Connectivity).online;
  protected readonly offlineId = `ft-mfa-proof-offline-${++nextId}`;
  private readonly passwordField = viewChild<PnTextField>('passwordField');

  protected readonly password = signal('');
  protected readonly showPassword = signal(false);
  protected readonly errors = new StepErrors();
  private readonly tried = signal(false);
  protected readonly banner = computed(
    () => this.errors.form() ?? (this.tried() ? undefined : this.reason()),
  );
  protected readonly busy = signal(false);
  protected readonly showBusy = delayedLoading(this.busy, LOADING_DELAY.button);

  constructor() {
    focusStep(() => this.passwordField());
  }

  protected async send(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || !this.online()) return;
    this.busy.set(true);
    this.tried.set(true);
    this.errors.clear();
    try {
      await this.prove()({ currentPassword: this.password(), code: '' });
    } catch (error) {
      this.errors.show(error);
      if (this.errors.fields()['currentPassword']) this.passwordField()?.focus();
    } finally {
      this.busy.set(false);
    }
  }
}
