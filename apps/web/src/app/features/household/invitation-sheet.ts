import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import type { HouseholdDetail, HouseholdInvitationInfo } from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnBadge } from '@manni2805/pane/badge';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnDialog } from '@manni2805/pane/dialog';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PN_SHEET_DATA, PnSheetOffline, PnSheetRef } from '@manni2805/pane/sheet';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import type { Message } from '../../core/api/error-message';
import { SessionService } from '../../core/auth/session.service';
import { FormatService } from '../../core/format/format.service';
import { HouseholdsService } from '../../core/households/households.service';
import { Connectivity } from '../../core/network/connectivity';
import { HouseholdFeedback, invitationError, isGone } from './household-feedback';
import { InvitationLink } from './invitation-link';

export interface InvitationSheetData {
  household: HouseholdDetail;
  invitation: HouseholdInvitationInfo;
  /** Whether somebody without an account may create one with it; `null` while unknown. */
  signupAllowed: boolean | null;
}

let nextId = 0;

/**
 * B21 · Invitation (admins), a sheet opened with `PnSheet.open()` from an open invitation on S13:
 * the address or "Invitation by link", a status badge and the rows invited by, sent, valid until
 * and permission. The link itself cannot be shown again – only its hash is stored (ADR 0012) – so
 * a link invitation offers "Renew link", which shows the new link once (`ft-invitation-link`); an
 * e-mail invitation offers "Send again". "Revoke" asks first. The sheet closes with `true` when
 * something changed, so S13 reads its invitations again. An invitation accepted or revoked
 * meanwhile (409 INVITATION_INVALID) says so above the buttons; a household or invitation that is
 * gone (404) closes the sheet with a toast. Offline both actions are disabled with the offline line.
 */
@Component({
  selector: 'ft-invitation-sheet',
  imports: [
    InvitationLink,
    PnBadge,
    PnBanner,
    PnButton,
    PnList,
    PnListRow,
    PnSheetOffline,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      @if (link(); as renewed) {
        <ft-invitation-link
          [link]="renewed"
          [signupAllowed]="signupAllowed"
          (done)="ref.close(true)"
        />
      } @else {
        <div class="ft-form">
          <div class="ft-invitation-head">
            <p class="t-headline">{{ invitation.email ?? t('household.invitation.byLink') }}</p>
            <pn-badge [tone]="invitation.status === 'expired' ? 'warning' : 'accent'">
              {{ t('household.invitation.status.' + invitation.status) }}
            </pn-badge>
          </div>
          <pn-list>
            <pn-list-row [title]="t('household.invitation.invitedBy')">
              <span pnValue>{{
                invitation.invitedByName ?? t('household.invitation.deletedUser')
              }}</span>
            </pn-list-row>
            <pn-list-row [title]="t('household.invitation.sent')">
              <span pnValue>{{ format.date(invitation.createdAt) }}</span>
            </pn-list-row>
            <pn-list-row [title]="t('household.invitation.validUntilLabel')">
              <span pnValue>{{ format.date(invitation.expiresAt) }}</span>
            </pn-list-row>
            <pn-list-row [title]="t('household.invitation.permission')">
              <span pnValue>{{
                t(invitation.canEdit ? 'household.canEdit' : 'household.viewOnly')
              }}</span>
            </pn-list-row>
          </pn-list>
          @if (invitation.via === 'link') {
            <p class="t-footnote ft-muted">{{ t('household.invitation.notRetrievable') }}</p>
          }
          <div class="pn-sheet-actions">
            @if (!online()) {
              <p pnSheetOffline [id]="offlineId">{{ t('offline.sheetHint') }}</p>
            }
            @if (error(); as message) {
              <pn-banner tone="danger" [title]="t('error.notSaved.title')">
                {{ t(message.key, message.params) }}
              </pn-banner>
            }
            <button
              pnButton
              variant="filled"
              size="lg"
              block
              type="button"
              [loading]="showBusy()"
              [disabled]="busy() || !online()"
              [attr.aria-describedby]="online() ? null : offlineId"
              (click)="renew()"
            >
              {{
                t(
                  invitation.via === 'link'
                    ? 'household.invitation.renew'
                    : 'household.invitation.sendAgain'
                )
              }}
            </button>
            <button
              pnButton
              variant="destructive"
              size="lg"
              block
              type="button"
              [disabled]="busy() || !online()"
              [attr.aria-describedby]="online() ? null : offlineId"
              (click)="revoke()"
            >
              {{ t('household.invitation.revoke') }}
            </button>
          </div>
        </div>
      }
    </ng-container>
  `,
})
export class InvitationSheet {
  private readonly data = inject(PN_SHEET_DATA) as InvitationSheetData;
  protected readonly ref = inject(PnSheetRef<boolean>);
  private readonly households = inject(HouseholdsService);
  private readonly feedback = inject(HouseholdFeedback);
  private readonly dialog = inject(PnDialog);
  private readonly transloco = inject(TranslocoService);
  private readonly session = inject(SessionService);
  protected readonly format = inject(FormatService);
  protected readonly online = inject(Connectivity).online;
  protected readonly offlineId = `ft-invitation-offline-${++nextId}`;

  protected readonly invitation = this.data.invitation;
  protected readonly signupAllowed = this.data.signupAllowed;
  protected readonly link = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly showBusy = delayedLoading(this.busy, LOADING_DELAY.button);
  protected readonly error = signal<Message | null>(null);
  private readonly ids = computed(() => [this.data.household.id, this.invitation.id] as const);

  constructor() {
    const subscription = this.session.ended.subscribe(() => this.ref.close());
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
  }

  /** A new link (shown once) or the e-mail again; either way valid for 7 more days. */
  protected async renew(): Promise<void> {
    await this.run(async () => {
      const renewed = await this.households.renewInvitation(...this.ids());
      if (renewed.via === 'link' && renewed.link !== null) {
        this.link.set(renewed.link);
      } else {
        this.feedback.done('household.invitation.sentAgain');
        this.ref.close(true);
      }
    });
  }

  protected async revoke(): Promise<void> {
    const t = (key: string) => this.transloco.translate(key);
    const confirmed = await this.dialog.confirm({
      title: t('household.invitation.revokeTitle'),
      text: t('household.invitation.revokeText'),
      confirmLabel: t('household.invitation.revoke'),
      cancelLabel: t('common.cancel'),
      kind: 'destructive',
    });
    if (!confirmed) return;
    await this.run(async () => {
      await this.households.revokeInvitation(...this.ids());
      this.feedback.done('household.invitation.revoked');
      this.ref.close(true);
    });
  }

  private async run(action: () => Promise<void>): Promise<void> {
    if (this.busy() || !this.online()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await action();
    } catch (error) {
      if (isGone(error)) {
        // The invitation or the household is gone: S13 reads it again (and says if the household is).
        this.feedback.notice('household.invitation.gone');
        this.ref.close(true);
        return;
      }
      this.error.set(invitationError(error));
    } finally {
      this.busy.set(false);
    }
  }
}
