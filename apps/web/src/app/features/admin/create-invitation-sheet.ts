import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  inject,
  model,
  output,
  signal,
  untracked,
} from '@angular/core';
import type { AdminInvitationCreateRequest } from '@fintrack/shared';
import { ErrorCode } from '@fintrack/shared/error-code';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnSheetComponent } from '@manni2805/pane/sheet';
import { AdminService } from '../../core/admin/admin.service';
import { SessionOverError, toApiError } from '../../core/api/api-error';
import { StepFailure } from '../mfa/step-errors';
import { StepSheet } from '../mfa/step-sheet';
import { InvitationForm } from './invitation-form';
import { LinkStep } from './link-step';

type State = { kind: 'form' } | { kind: 'link'; link: string };

const failure = (key: string) => new StepFailure({ key, params: {} });

/**
 * B35 · Create invitation, opened from S33 and S31: an optional note and an optional address, then the
 * link to a new account, shown once.
 *
 * The link lives only in this sheet and is forgotten when it closes, also because the session has
 * ended. Nothing is sent again by itself: after a lost answer there may be an invitation whose link
 * nobody has seen, so the sheet says to withdraw it.
 */
@Component({
  selector: 'ft-create-invitation-sheet',
  imports: [InvitationForm, LinkStep, PnSheetComponent, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      @let state = steps.state();
      <pn-sheet
        [title]="t(state.kind === 'link' ? 'admin.invite.ready' : 'admin.invite.title')"
        [open]="open()"
        (closed)="steps.leave()"
      >
        @if (steps.rendered()) {
          @if (state.kind === 'link') {
            <ft-link-step
              [text]="t('admin.invite.give')"
              [link]="state.link"
              [validity]="t('admin.invite.once')"
              (done)="open.set(false)"
            />
          } @else {
            <!-- Each opening starts with empty fields. -->
            @for (opening of [openings()]; track opening) {
              <ft-invitation-form [create]="create" />
            }
          }
        }
      </pn-sheet>
    </ng-container>
  `,
})
export class CreateInvitationSheet {
  readonly open = model(false);
  /** There is a new invitation, or there may be one. */
  readonly changed = output();

  private readonly admin = inject(AdminService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly steps = new StepSheet<State>(this.open, { kind: 'form' });
  protected readonly openings = signal(0);

  constructor() {
    effect(() => {
      if (this.open()) untracked(() => this.openings.update((n) => n + 1));
    });
  }

  protected readonly create = async (invitation: AdminInvitationCreateRequest): Promise<void> => {
    const opening = this.openings();
    try {
      const { link } = await this.admin.createInvitation(invitation);
      // Closed meanwhile: nobody waits for it, and it must not show up the next time.
      if (opening === this.openings()) this.steps.show({ kind: 'link', link });
      this.tellChanged();
    } catch (thrown) {
      const error = toApiError(thrown);
      if (error instanceof SessionOverError) throw error;
      if (error.code === ErrorCode.UNAUTHENTICATED) throw failure('admin.user.signedInAgain');
      if (error.code !== null) throw error;
      this.tellChanged();
      throw failure('admin.invite.lost');
    }
  };

  private tellChanged(): void {
    if (!this.destroyRef.destroyed) this.changed.emit();
  }
}
