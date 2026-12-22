import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
} from '@angular/core';
import type { AdminInvitation } from '@fintrack/shared';
import { ErrorCode } from '@fintrack/shared/error-code';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnDialog } from '@manni2805/pane/dialog';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PnSheetComponent, PnSheetOffline } from '@manni2805/pane/sheet';
import { PnToast } from '@manni2805/pane/toast';
import { errorFocus } from '../../building-blocks/error-focus/error-focus';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { AdminService } from '../../core/admin/admin.service';
import {
  type ApiError,
  SessionOverError,
  hasErrorCode,
  toApiError,
} from '../../core/api/api-error';
import { type Message, errorMessage } from '../../core/api/error-message';
import { SessionService } from '../../core/auth/session.service';
import { FormatService } from '../../core/format/format.service';
import { Connectivity } from '../../core/network/connectivity';

/**
 * B36 · Open invitation, opened from S33: what it is for, and “Withdraw invitation”, which asks first.
 * Its link cannot be shown again, only a hash of it is stored (ADR 0012).
 *
 * If the invitation is gone meanwhile (used, expired or withdrawn), the sheet closes and says so. After
 * a lost answer it looks whether the invitation is still open; nothing is sent again by itself.
 *
 * It can be closed while the request runs, and another invitation opened. The answer then leaves that
 * one alone: a toast says what happened.
 */
@Component({
  selector: 'ft-open-invitation-sheet',
  imports: [
    PnBanner,
    PnButton,
    PnList,
    PnListRow,
    PnSheetComponent,
    PnSheetOffline,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <pn-sheet [title]="t('admin.invitations.one')" [open]="open()" (closed)="open.set(false)">
        @if (invitation(); as current) {
          <div class="ft-form">
            <pn-list [footer]="t('admin.invitations.linkGone')">
              <pn-list-row class="ft-long-value-row">
                <span pnTitle class="ft-row-title-wrap">{{ t('admin.invitations.note') }}</span>
                <span pnValue class="ft-long-name">{{
                  current.note ?? t('admin.invitations.noNote')
                }}</span>
              </pn-list-row>
              @if (current.email) {
                <pn-list-row class="ft-long-value-row">
                  <span pnTitle class="ft-row-title-wrap">{{ t('auth.field.email') }}</span>
                  <span pnValue class="ft-long-name">{{ current.email }}</span>
                </pn-list-row>
              }
              <pn-list-row class="ft-long-value-row">
                <span pnTitle class="ft-row-title-wrap">{{ t('admin.user.created') }}</span>
                <span pnValue>{{ format.relativeMoment(current.createdAt) }}</span>
              </pn-list-row>
              <pn-list-row class="ft-long-value-row">
                <span pnTitle class="ft-row-title-wrap">{{
                  t('household.invitation.validUntilLabel')
                }}</span>
                <span pnValue>{{ format.date(current.expiresAt) }}</span>
              </pn-list-row>
            </pn-list>
            <div class="pn-sheet-actions">
              @if (!online()) {
                <p pnSheetOffline id="ft-open-invitation-offline">{{ t('offline.sheetHint') }}</p>
              }
              @if (problem(); as message) {
                <pn-banner tone="danger" [title]="t('error.notSaved.title')">
                  {{ t(message.key, message.params) }}
                </pn-banner>
              }
              <button
                pnButton
                variant="destructive"
                size="lg"
                block
                type="button"
                [loading]="showBusy()"
                [disabled]="busy() || !online()"
                [attr.aria-describedby]="online() ? null : 'ft-open-invitation-offline'"
                (click)="withdraw(current.id, $event)"
              >
                {{ t('admin.invitations.withdraw.action') }}
              </button>
            </div>
          </div>
        }
      </pn-sheet>
    </ng-container>
  `,
})
export class OpenInvitationSheet {
  readonly open = model(false);
  readonly invitation = input.required<AdminInvitation | null>();
  /** The invitation is not open any more. */
  readonly withdrawn = output();

  private readonly admin = inject(AdminService);
  private readonly session = inject(SessionService);
  private readonly dialog = inject(PnDialog);
  private readonly toast = inject(PnToast);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly focusAgain = errorFocus();
  protected readonly format = inject(FormatService);
  protected readonly online = inject(Connectivity).online;

  protected readonly problem = signal<Message | null>(null);
  protected readonly busy = signal(false);
  protected readonly showBusy = delayedLoading(this.busy, LOADING_DELAY.button);

  constructor() {
    effect(() => {
      if (this.open()) untracked(() => this.problem.set(null));
    });
  }

  protected async withdraw(id: string, { currentTarget }: Event): Promise<void> {
    if (this.busy() || !this.online()) return;
    const t = (key: string) =>
      this.transloco.translate<string>(`admin.invitations.withdraw.${key}`);
    const confirmed = await this.dialog.confirm({
      title: t('title'),
      text: t('text'),
      confirmLabel: t('confirm'),
      cancelLabel: this.transloco.translate('common.cancel'),
      kind: 'destructive',
    });
    if (!confirmed || !this.open() || this.destroyRef.destroyed) return;
    this.busy.set(true);
    this.problem.set(null);
    try {
      await this.settle(id);
    } finally {
      this.busy.set(false);
      if (this.problem() && currentTarget instanceof HTMLElement) this.focusAgain(currentTarget);
    }
  }

  private async settle(id: string): Promise<void> {
    let error: ApiError;
    try {
      await this.admin.withdrawInvitation(id);
      return this.finish(id, 'admin.invitations.withdraw.done', 'success');
    } catch (thrown) {
      error = toApiError(thrown);
    }
    if (error instanceof SessionOverError) return;
    const gone = error.status === 404 || (error.code === null && (await this.isGone(id)));
    if (gone) return this.finish(id, 'household.invitation.gone', 'warning');
    this.fail(
      id,
      hasErrorCode(error, ErrorCode.UNAUTHENTICATED)
        ? { key: 'admin.user.signedInAgain', params: {} }
        : errorMessage(error),
    );
  }

  /** Whether the sheet still shows this invitation; the user may have opened another one meanwhile. */
  private shows(id: string): boolean {
    return !this.destroyRef.destroyed && this.open() && this.invitation()?.id === id;
  }

  private fail(id: string, message: Message): void {
    if (this.shows(id)) return this.problem.set(message);
    // Without the role the page says “No access”, which explains it.
    if (!this.session.user()?.isInstanceAdmin) return;
    const title = this.transloco.translate<string>('error.notSaved.title');
    const text = this.transloco.translate<string>(message.key, message.params);
    this.toast.show(`${title}: ${text}`, { tone: 'danger' });
  }

  /** After a lost answer; without another one nobody knows. */
  private async isGone(id: string): Promise<boolean> {
    try {
      return !(await this.admin.invitations()).some((invitation) => invitation.id === id);
    } catch {
      return false;
    }
  }

  private finish(id: string, key: string, tone: 'success' | 'warning'): void {
    this.toast.show(this.transloco.translate(key), { tone });
    if (this.shows(id)) this.open.set(false);
    if (!this.destroyRef.destroyed) this.withdrawn.emit();
  }
}
