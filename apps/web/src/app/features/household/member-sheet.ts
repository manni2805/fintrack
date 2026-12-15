import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
} from '@angular/core';
import type { HouseholdDetail, HouseholdMemberInfo, MemberUpdateRequest } from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnAvatar } from '@manni2805/pane/avatar';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnDialog } from '@manni2805/pane/dialog';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PN_SHEET_DATA, PnSheetOffline, PnSheetRef } from '@manni2805/pane/sheet';
import { PnSwitch } from '@manni2805/pane/switch';
import type { Message } from '../../core/api/error-message';
import { SessionService } from '../../core/auth/session.service';
import { FormatService } from '../../core/format/format.service';
import { HouseholdsService } from '../../core/households/households.service';
import { Connectivity } from '../../core/network/connectivity';
import { HouseholdFeedback, isGone, sheetError } from './household-feedback';

export interface MemberSheetData {
  household: HouseholdDetail;
  member: HouseholdMemberInfo;
}

let nextId = 0;

/**
 * B22 · Member (admins of a shared household), a sheet opened with `PnSheet.open()`: avatar, name,
 * e-mail and the joining date; for a member the switch "Can edit" (applies at once), "Make
 * manager" (adds an admin, it does not hand over) or, for a manager, "Make member", and "Remove
 * member" after `PnDialog.confirm()`. For the user's own row "Make member" steps down (confirmed)
 * and there is no "Remove member" – leaving is on S13. The last manager cannot be demoted or
 * removed: the API answers `409 LAST_ADMIN`, shown above the buttons. The sheet closes with `true`
 * when the role changed or the member was removed; S13 reads the members again whenever it closes.
 * A member or household that is gone (404) closes it with a toast; S13 then reads the household
 * again (and says so if the household itself is gone). Offline the changes are disabled with the
 * offline line.
 */
@Component({
  selector: 'ft-member-sheet',
  imports: [
    PnAvatar,
    PnBanner,
    PnButton,
    PnList,
    PnListRow,
    PnSheetOffline,
    PnSwitch,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ft-form" *transloco="let t">
      @let current = member();
      <div class="ft-member-head">
        <pn-avatar size="lg" [name]="current.name" />
        <div>
          <p class="t-headline">{{ current.name }}</p>
          @if (current.email) {
            <p class="t-footnote ft-muted">{{ current.email }}</p>
          }
          <p class="t-footnote ft-muted">
            {{ t('household.member.since', { date: format.date(current.joinedAt) }) }}
          </p>
        </div>
      </div>
      @if (current.role === 'member') {
        <pn-list>
          <pn-list-row
            [title]="t('household.canEdit')"
            [subtitle]="t('household.member.canEditHint')"
          >
            <pn-switch
              pnTrailing
              [label]="t('household.canEdit')"
              [checked]="current.canEdit"
              [disabled]="busy() || !online()"
              (checkedChange)="change({ canEdit: $event })"
            />
          </pn-list-row>
        </pn-list>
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
          variant="tinted"
          size="lg"
          block
          type="button"
          [disabled]="busy() || !online()"
          [attr.aria-describedby]="online() ? null : offlineId"
          (click)="changeRole()"
        >
          {{
            t(
              current.role === 'admin'
                ? 'household.member.makeMember'
                : 'household.member.makeAdmin'
            )
          }}
        </button>
        @if (!self()) {
          <button
            pnButton
            variant="destructive"
            size="lg"
            block
            type="button"
            [disabled]="busy() || !online()"
            [attr.aria-describedby]="online() ? null : offlineId"
            (click)="remove()"
          >
            {{ t('household.member.remove') }}
          </button>
        }
      </div>
    </div>
  `,
})
export class MemberSheet {
  private readonly data = inject(PN_SHEET_DATA) as MemberSheetData;
  private readonly ref = inject(PnSheetRef<boolean>);
  private readonly households = inject(HouseholdsService);
  private readonly feedback = inject(HouseholdFeedback);
  private readonly dialog = inject(PnDialog);
  private readonly transloco = inject(TranslocoService);
  private readonly session = inject(SessionService);
  private readonly injector = inject(Injector);
  protected readonly format = inject(FormatService);
  protected readonly online = inject(Connectivity).online;
  protected readonly offlineId = `ft-member-offline-${++nextId}`;

  protected readonly member = signal(this.data.member);
  protected readonly self = computed(() => this.member().userId === this.session.user()?.id);
  protected readonly busy = signal(false);
  protected readonly error = signal<Message | null>(null);
  constructor() {
    const subscription = this.session.ended.subscribe(() => this.ref.close());
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
  }

  /** "Can edit" applies at once; the sheet stays open. */
  protected async change(body: MemberUpdateRequest): Promise<boolean> {
    if (this.busy() || !this.online()) return false;
    const before = this.member();
    if (body.canEdit !== undefined) this.member.set({ ...before, canEdit: body.canEdit });
    this.busy.set(true);
    this.error.set(null);
    try {
      this.member.set(
        await this.households.updateMember(this.data.household.id, before.userId, body),
      );
      return true;
    } catch (error) {
      // The switch moves back to the saved state once it was drawn in the new one.
      afterNextRender(() => this.member.set(before), { injector: this.injector });
      await this.failed(error);
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  protected async changeRole(): Promise<void> {
    const t = (key: string) => this.transloco.translate(key);
    const role = this.member().role === 'admin' ? 'member' : 'admin';
    if (role === 'member' && this.self()) {
      const confirmed = await this.dialog.confirm({
        title: t('household.member.stepDownTitle'),
        text: t('household.member.stepDownText'),
        confirmLabel: t('household.member.makeMember'),
        cancelLabel: t('common.cancel'),
        kind: 'destructive',
      });
      if (!confirmed) return;
    }
    if (await this.change({ role })) {
      if (this.self()) await this.households.refresh().catch(() => undefined);
      this.ref.close(true);
    }
  }

  protected async remove(): Promise<void> {
    const name = this.member().name;
    const t = (key: string, params?: Record<string, unknown>) =>
      this.transloco.translate(key, params);
    const confirmed = await this.dialog.confirm({
      title: t('household.member.removeTitle', { name }),
      text: t('household.member.removeText', { name }),
      confirmLabel: t('household.member.remove'),
      cancelLabel: t('common.cancel'),
      kind: 'destructive',
    });
    if (!confirmed || !this.online()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.households.removeMember(this.data.household.id, this.member().userId);
      this.feedback.done('household.member.removed', { name });
      this.ref.close(true);
    } catch (error) {
      await this.failed(error);
    } finally {
      this.busy.set(false);
    }
  }

  private async failed(error: unknown): Promise<void> {
    if (isGone(error)) {
      // The member left or the household is gone: S13 reads it again (and says if the household is).
      this.feedback.notice('household.member.gone', { name: this.member().name });
      this.ref.close(true);
      return;
    }
    this.error.set(sheetError(error));
  }
}
