import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import {
  type AdminInvitationCreateRequest,
  APP_INVITATION_NOTE_MAX_LENGTH,
} from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnSheetOffline } from '@manni2805/pane/sheet';
import { PnTextField } from '@manni2805/pane/text-field';
import { errorFocus } from '../../building-blocks/error-focus/error-focus';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { Connectivity } from '../../core/network/connectivity';
import { StepErrors } from '../mfa/step-errors';

/**
 * The first step of B35: note and address, both optional. What is empty is not sent. `create` rejects
 * with what the form then shows, at the fields or above the button.
 */
@Component({
  selector: 'ft-invitation-form',
  imports: [PnBanner, PnButton, PnSheetOffline, PnTextField, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="ft-form" novalidate (submit)="send($event)" *transloco="let t">
      @let noteError = errors.fields()['note'];
      <pn-text-field
        name="note"
        autocomplete="off"
        [maxlength]="noteMax"
        [label]="t('admin.invite.note')"
        [placeholder]="t('admin.invite.notePlaceholder')"
        [hint]="t('admin.invite.noteHint')"
        [error]="noteError ? t(noteError.key, noteError.params) : undefined"
        [(value)]="note"
      />
      @let emailError = errors.fields()['email'];
      <pn-text-field
        name="email"
        type="email"
        autocomplete="off"
        [label]="t('admin.invite.email')"
        placeholder="name@example.com"
        [hint]="t('admin.invite.emailHint')"
        [error]="emailError ? t(emailError.key, emailError.params) : undefined"
        [(value)]="email"
      />
      <p class="t-footnote ft-muted">{{ t('admin.invite.household') }}</p>
      <div class="pn-sheet-actions">
        @if (!online()) {
          <p pnSheetOffline id="ft-create-invitation-offline">{{ t('offline.sheetHint') }}</p>
        }
        @if (errors.form(); as error) {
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
          [attr.aria-describedby]="online() ? null : 'ft-create-invitation-offline'"
        >
          {{ t('admin.invite.submit') }}
        </button>
      </div>
    </form>
  `,
})
export class InvitationForm {
  readonly create = input.required<(invitation: AdminInvitationCreateRequest) => Promise<void>>();

  private readonly focusError = errorFocus();
  protected readonly online = inject(Connectivity).online;
  protected readonly noteMax = APP_INVITATION_NOTE_MAX_LENGTH;
  protected readonly note = signal('');
  protected readonly email = signal('');
  protected readonly errors = new StepErrors();
  protected readonly busy = signal(false);
  protected readonly showBusy = delayedLoading(this.busy, LOADING_DELAY.button);

  protected async send(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || !this.online()) return;
    const [note, email] = [this.note().trim(), this.email().trim()];
    this.errors.clear();
    this.busy.set(true);
    try {
      await this.create()({ ...(note && { note }), ...(email && { email }) });
    } catch (error) {
      this.errors.show(error);
      this.focusError();
    } finally {
      this.busy.set(false);
    }
  }
}
