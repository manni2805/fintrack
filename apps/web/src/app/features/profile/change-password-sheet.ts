import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnCheckbox } from '@manni2805/pane/checkbox';
import { PnSheetOffline, PnSheetRef } from '@manni2805/pane/sheet';
import { PnTextField } from '@manni2805/pane/text-field';
import { PnToast } from '@manni2805/pane/toast';
import { EmptyFields, emptyErrors } from '../../building-blocks/error-focus/empty-fields';
import { errorFocus } from '../../building-blocks/error-focus/error-focus';
import { PasswordRules } from '../../building-blocks/password-rules/password-rules';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import {
  type Message,
  errorMessage,
  fieldMessage,
  fieldMessages,
} from '../../core/api/error-message';
import { SessionService } from '../../core/auth/session.service';
import { Connectivity } from '../../core/network/connectivity';

/**
 * B25 · Change password, a sheet opened with `PnSheet.open()`. The repeated password is checked
 * here, and so is an empty current one, which would count as wrong; the current password and the
 * rules of the new one by the API (field errors `CURRENT_PASSWORD_INCORRECT`, `PASSWORD_TOO_*`).
 * Success replaces this session (new CSRF token) and ends every other one. Offline the primary
 * action is disabled with the offline line; a failed save keeps the input and says so above the
 * buttons; an expired session opens D02 over the sheet (E5). The sheet closes when the session ends
 * here or another user signs in.
 */
@Component({
  selector: 'ft-change-password-sheet',
  imports: [
    PasswordRules,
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
      @let currentError = errors()['currentPassword'];
      <pn-text-field
        name="currentPassword"
        icon="lock"
        autocomplete="current-password"
        [type]="showPassword() ? 'text' : 'password'"
        [label]="t('auth.field.currentPassword')"
        [error]="currentError ? t(currentError.key, currentError.params) : undefined"
        [(value)]="currentPassword"
      />
      @let newError = errors()['newPassword'];
      <pn-text-field
        name="newPassword"
        icon="lock"
        autocomplete="new-password"
        [type]="showPassword() ? 'text' : 'password'"
        [label]="t('auth.field.newPassword')"
        [error]="newError ? t(newError.key, newError.params) : undefined"
        [(value)]="newPassword"
      />
      <ft-password-rules [password]="newPassword()" />
      @let repeatError = errors()['repeatPassword'];
      <pn-text-field
        name="repeatPassword"
        icon="lock"
        autocomplete="new-password"
        [type]="showPassword() ? 'text' : 'password'"
        [label]="t('auth.field.repeatPassword')"
        [error]="repeatError ? t(repeatError.key, repeatError.params) : undefined"
        [(value)]="repeatPassword"
      />
      @let firstError = currentError ?? newError ?? repeatError;
      <p class="ft-visually-hidden" role="alert">
        {{ firstError ? t(firstError.key, firstError.params) : '' }}
      </p>
      <pn-checkbox name="showPassword" [(checked)]="showPassword">{{
        t('auth.field.showPassword')
      }}</pn-checkbox>
      <div class="pn-sheet-actions">
        @if (!online()) {
          <p pnSheetOffline [id]="offlineId">{{ t('offline.sheetHint') }}</p>
        }
        @if (formError(); as error) {
          <pn-banner tone="danger" [title]="t('error.notSaved.title')">
            {{ t(error.key, error.params) }}
          </pn-banner>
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
          {{ t('profile.changePassword') }}
        </button>
      </div>
    </form>
  `,
})
export class ChangePasswordSheet {
  private readonly session = inject(SessionService);
  private readonly sheet = inject(PnSheetRef);
  private readonly toast = inject(PnToast);
  private readonly transloco = inject(TranslocoService);
  protected readonly online = inject(Connectivity).online;
  protected readonly offlineId = 'ft-change-password-offline';

  protected readonly currentPassword = signal('');
  protected readonly newPassword = signal('');
  protected readonly repeatPassword = signal('');
  protected readonly showPassword = signal(false);
  private readonly focusError = errorFocus();
  private readonly empty = new EmptyFields();
  protected readonly errors = signal<Record<string, Message>>({});
  protected readonly formError = signal<Message | null>(null);
  protected readonly busy = signal(false);
  protected readonly showBusy = delayedLoading(this.busy, LOADING_DELAY.button);

  constructor() {
    const subscription = this.session.ended.subscribe(() => this.sheet.close());
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
  }

  private showRefused(errors: Record<string, Message>): void {
    this.errors.set(errors);
    this.focusError();
  }

  protected async send(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || !this.online()) return;
    this.empty.clear();
    this.errors.set({});
    this.formError.set(null);
    const errors = emptyErrors({ currentPassword: this.currentPassword() });
    if (this.newPassword() !== this.repeatPassword()) {
      errors['repeatPassword'] = fieldMessage('PASSWORD_MISMATCH');
    }
    if (this.empty.found(errors, (found) => this.showRefused(found))) return;
    this.busy.set(true);
    try {
      await this.session.changePassword({
        currentPassword: this.currentPassword(),
        newPassword: this.newPassword(),
      });
      this.toast.show(this.transloco.translate('profile.passwordChanged'), { tone: 'success' });
      this.sheet.close();
    } catch (error) {
      const fields = fieldMessages(error);
      if (Object.keys(fields).length > 0) this.errors.set(fields);
      else this.formError.set(errorMessage(error));
      this.focusError();
    } finally {
      this.busy.set(false);
    }
  }
}
