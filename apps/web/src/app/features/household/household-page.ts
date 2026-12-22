import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { Router } from '@angular/router';
import {
  ErrorCode,
  type HouseholdAction,
  type HouseholdDetail,
  type HouseholdInvitationInfo,
  type HouseholdMemberInfo,
  canPerform,
  knownTimeZone,
} from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnBadge } from '@manni2805/pane/badge';
import { PnButton } from '@manni2805/pane/button';
import { PnCard } from '@manni2805/pane/card';
import { PnDialog } from '@manni2805/pane/dialog';
import { PnIconButton } from '@manni2805/pane/icon-button';
import { PnIconGroup } from '@manni2805/pane/icon-group';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { type PnMenuItem, PnMenu, PnMenuTrigger } from '@manni2805/pane/menu';
import { PnSectionHeader } from '@manni2805/pane/section-header';
import { PnSheet } from '@manni2805/pane/sheet';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { PnTooltip } from '@manni2805/pane/tooltip';
import { HouseholdSwitchSheet } from '../../building-blocks/household-switcher/household-switch-sheet';
import { LoadProblem } from '../../building-blocks/load-problem/load-problem';
import { delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { OfflineBanner } from '../../building-blocks/offline-banner/offline-banner';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { type ApiError, hasErrorCode, isUnanswered, toApiError } from '../../core/api/api-error';
import { HOME_URL, SessionService } from '../../core/auth/session.service';
import { CLOCK } from '../../core/clock';
import { FormatService } from '../../core/format/format.service';
import { HouseholdsService } from '../../core/households/households.service';
import { Connectivity } from '../../core/network/connectivity';
import { readAgain } from '../../core/network/read-again';
import { TimeZones } from '../../core/time-zone/time-zones';
import { NotificationBell } from '../notifications/notification-bell';
import { HouseholdActions } from './household-actions';
import { HouseholdFeedback, isGone } from './household-feedback';
import { HouseholdNameSheet } from './household-name-sheet';
import { HouseholdSharingSettings } from './household-sharing';
import { InvitationSheet, type InvitationSheetData } from './invitation-sheet';
import { InviteSheet, type InviteSheetData } from './invite-sheet';
import { MemberSheet, type MemberSheetData } from './member-sheet';
import { TimeZoneSheet, type TimeZoneSheetData } from './time-zone-sheet';
import { LanguageService } from '../../i18n/language.service';

/** What S13 shows of the active household. */
export interface HouseholdData {
  detail: HouseholdDetail;
  members: HouseholdMemberInfo[];
  /**
   * Open invitations (pending or expired), newest first; empty for non-admins, `null` without a
   * connection.
   */
  invitations: HouseholdInvitationInfo[] | null;
  /**
   * Whether somebody without an account may create one with an invitation (ADR 0010); read with the
   * invitations, `null` without them.
   */
  signupAllowed: boolean | null;
}

type Invitations = Pick<HouseholdData, 'invitations' | 'signupAllowed'>;
const NO_INVITATIONS: Invitations = { invitations: [], signupAllowed: null };

/** Invitations S13 lists: those that can still be used or renewed. */
const OPEN_STATUSES = new Set(['pending', 'expired']);

/**
 * S13 · Household: the active household with its members, (admins of a shared household) its
 * open invitations and its sharing. What the user may do follows the shared permission policy
 * (ADR 0011): actions without permission are hidden, the server stays the authority. The page
 * loads again when the active household changes; a household that is gone (404) leaves the page.
 */
@Component({
  selector: 'ft-household-page',
  imports: [
    HouseholdSharingSettings,
    HouseholdSwitchSheet,
    LoadProblem,
    NotificationBell,
    OfflineBanner,
    PageHeader,
    PnButton,
    PnBadge,
    PnCard,
    PnIconButton,
    PnIconGroup,
    PnList,
    PnListRow,
    PnMenu,
    PnMenuTrigger,
    PnSectionHeader,
    PnSkeleton,
    PnTooltip,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <ft-page-header inSidebar [title]="t('nav.household')" (navigate)="go('/more')">
        <pn-icon-group pnTrailing [label]="t('nav.household')">
          <ft-notification-bell />
          <pn-tooltip side="start" [label]="t('common.moreActions')">
            <button
              pnIconButton
              variant="plain"
              icon="more"
              [label]="t('common.moreActions')"
              [pnMenuTrigger]="menu"
            ></button>
          </pn-tooltip>
        </pn-icon-group>
      </ft-page-header>
      <pn-menu #menu [label]="t('nav.household')" [items]="menuItems()" />
      <div class="ft-page">
        @if (!online()) {
          <ft-offline-banner />
        }
        @if (loadError(); as error) {
          <ft-load-problem [error]="error" (retry)="retry()" (back)="go(homeUrl)" />
        } @else if (data(); as current) {
          @let detail = current.detail;
          <pn-card class="ft-household-card">
            <h2 class="t-title-3">{{ detail.name ?? t('household.privateName') }}</h2>
            <p class="t-footnote ft-muted">
              @if (detail.isPrivate) {
                {{ t('household.onlyForYou') }}
              } @else if (detail.role === 'admin') {
                {{
                  t('household.membersWithRole', {
                    members: t('household.members', { n: current.members.length }),
                    role: t('household.role.admin'),
                  })
                }}
              } @else {
                {{ t('household.members', { n: current.members.length }) }}
              }
            </p>
            <button
              pnButton
              variant="tinted"
              type="button"
              aria-haspopup="dialog"
              (click)="openSwitch()"
            >
              {{ t('household.switch') }}
            </button>
          </pn-card>
          <ft-household-switch-sheet
            [households]="households.households()"
            [activeId]="detail.id"
            [offline]="!online()"
            [(open)]="switchOpen"
            (choose)="actions.switchTo($event)"
            (create)="actions.create()"
          />

          <section>
            <pn-section-header [title]="t('household.membersTitle')" />
            <pn-list class="ft-members">
              @for (member of current.members; track member.userId) {
                @let title =
                  member.userId === userId()
                    ? t('household.you', { name: member.name })
                    : member.name;
                @if (canManageMembers()) {
                  <pn-list-row
                    icon="user"
                    chevron
                    [title]="title"
                    [subtitle]="memberLine(member, t)"
                    (click)="openMember(member)"
                  />
                } @else {
                  <pn-list-row icon="user" [title]="title" [subtitle]="memberLine(member, t)" />
                }
              }
            </pn-list>
          </section>

          @if (canInvite()) {
            <section>
              <pn-section-header [title]="t('household.invitationsTitle')" />
              <pn-list
                class="ft-invitations"
                [footer]="
                  current.invitations === null
                    ? t('household.invitationsOffline')
                    : current.invitations.length
                      ? undefined
                      : t('household.noInvitations')
                "
              >
                @for (invitation of current.invitations ?? []; track invitation.id) {
                  <pn-list-row
                    chevron
                    (click)="openInvitation(invitation)"
                    [icon]="invitation.via === 'email' ? 'mail' : 'share'"
                    [title]="invitation.email ?? t('household.invitation.byLink')"
                    [subtitle]="
                      t(
                        invitation.status === 'expired'
                          ? 'household.invitation.expiredOn'
                          : 'household.invitation.validUntil',
                        { date: format.date(invitation.expiresAt) }
                      )
                    "
                  >
                    <pn-badge
                      pnTrailing
                      [tone]="invitation.status === 'expired' ? 'warning' : 'accent'"
                    >
                      {{ t('household.invitation.status.' + invitation.status) }}
                    </pn-badge>
                  </pn-list-row>
                }
              </pn-list>
            </section>
          }

          @if (detail.isPrivate) {
            <section>
              <pn-section-header [title]="t('household.sharingTitle')" />
              <p class="ft-section-hint t-footnote">{{ t('household.privateSharing') }}</p>
            </section>
          } @else if (canChangeSharing()) {
            <section>
              <pn-section-header [title]="t('household.sharingTitle')" />
              <ft-household-sharing [household]="detail" (changed)="updated($event)" />
            </section>
          }

          <section>
            <pn-section-header [title]="t('timeZone.section')" />
            <pn-list
              class="ft-household-general"
              [footer]="
                t('timeZone.footer') + (canChangeTimeZone() ? '' : ' ' + t('timeZone.onlyAdmins'))
              "
            >
              <pn-list-row
                icon="globe"
                chevron
                [disabled]="!canChangeTimeZone() || !online()"
                [title]="t('timeZone.title')"
                [subtitle]="zoneText(detail.timeZone)"
                (click)="chooseTimeZone()"
              />
            </pn-list>
          </section>
        } @else {
          <div [attr.aria-busy]="true">
            @if (skeleton()) {
              <pn-skeleton variant="block" height="96" />
            }
          </div>
        }
      </div>
    </ng-container>
  `,
})
export class HouseholdPage {
  protected readonly households = inject(HouseholdsService);
  protected readonly actions = inject(HouseholdActions);
  private readonly session = inject(SessionService);
  private readonly feedback = inject(HouseholdFeedback);
  private readonly router = inject(Router);
  protected readonly homeUrl = HOME_URL;
  protected readonly format = inject(FormatService);
  private readonly zones = inject(TimeZones);
  private readonly now = inject(CLOCK);
  protected readonly online = inject(Connectivity).online;

  protected readonly data = signal<HouseholdData | null>(null);
  protected readonly loadError = signal<ApiError | null>(null);
  protected readonly switchOpen = signal(false);
  protected readonly skeleton = delayedLoading(
    computed(() => this.data() === null && this.loadError() === null),
  );
  protected readonly userId = computed(() => this.session.user()?.id ?? null);
  private readonly sheet = inject(PnSheet);
  private readonly dialog = inject(PnDialog);
  private readonly transloco = inject(TranslocoService);
  private readonly language = inject(LanguageService);
  private readonly destroyRef = inject(DestroyRef);
  /** What the shared policy allows the user in this household (ADR 0011). */
  private allows(action: HouseholdAction): boolean {
    const detail = this.data()?.detail;
    return detail ? canPerform(detail, action) : false;
  }
  protected readonly canChangeSharing = computed(() => this.allows('household.changeSharing'));
  /** The same right as the name: an admin, also in the private household (ADR 0032). */
  protected readonly canChangeTimeZone = computed(() => this.allows('household.rename'));
  protected readonly canManageMembers = computed(() => this.allows('members.update'));
  /** "More actions": what the user may do here; actions without permission are missing. */
  protected readonly menuItems = computed<PnMenuItem[]>(() => {
    this.language.lang();
    const t = (key: string) => this.transloco.translate(key);
    const items: PnMenuItem[] = [];
    if (this.allows('household.rename')) {
      items.push({
        label: t('household.rename'),
        icon: 'edit',
        onSelect: () => void this.rename(),
      });
    }
    if (this.allows('invitations.manage')) {
      items.push({
        label: t('household.invite.action'),
        icon: 'send',
        onSelect: () => void this.invite(),
      });
    }
    items.push({
      label: t('household.create'),
      icon: 'plus',
      onSelect: () => void this.actions.create(),
    });
    if (this.allows('household.leave')) {
      items.push({
        label: t('household.leave.action'),
        icon: 'logout',
        onSelect: () => void this.leave(false),
      });
    }
    if (this.allows('household.dissolve')) {
      items.push({
        label: t('household.dissolve.action'),
        icon: 'trash',
        destructive: true,
        onSelect: () => void this.leave(true),
      });
    }
    return items;
  });
  protected readonly canInvite = computed(() => this.allows('invitations.manage'));
  /** Ignores answers for a household that is no longer the one shown. */
  private loads = 0;
  /** Set when the household is gone and the page is being left. */
  private leaving = false;
  /** The latest read of {@link leaveText}; an earlier one no longer counts. */
  private leaveRequest = 0;

  constructor() {
    readAgain(() => this.retry());
    effect(() => {
      const id = this.households.activeId();
      if (id && !this.leaving) untracked(() => void this.load(id));
    });
  }

  protected readonly retry = (): void => {
    const id = this.households.activeId();
    if (id) void this.load(id);
  };

  /** B19, then the household again. */
  protected async rename(): Promise<void> {
    const detail = this.data()?.detail;
    if (!detail) return;
    const ref = this.sheet.open<HouseholdDetail>(
      HouseholdNameSheet,
      { household: detail },
      { title: this.transloco.translate('household.rename') },
    );
    if (await ref.closed) this.retry();
  }

  /** B39, then the household as the server returned it. */
  protected async chooseTimeZone(): Promise<void> {
    const household = this.data()?.detail;
    if (!household) return;
    const data: TimeZoneSheetData = { household };
    const ref = this.sheet.open<HouseholdDetail>(TimeZoneSheet, data, {
      title: this.transloco.translate('timeZone.title'),
    });
    const detail = await ref.closed;
    // Not when another household is shown by now.
    if (detail && this.data()?.detail.id === detail.id) this.updated(detail);
  }

  /** Leave or dissolve after confirming (PnDialog.confirm), then the start page. */
  protected async leave(dissolve: boolean): Promise<void> {
    const detail = this.data()?.detail;
    if (!detail?.name) return;
    const kind = dissolve ? 'household.dissolve' : 'household.leave';
    const text = dissolve ? 'household.dissolve.text' : await this.leaveText(detail.id);
    if (!text) return;
    // Without a connection the members may be those of the device, and nothing can be left anyway.
    if (!this.online()) return this.feedback.offline();
    const t = (key: string, params?: Record<string, unknown>) =>
      this.transloco.translate(key, params);
    const confirmed = await this.dialog.confirm({
      title: t(`${kind}.title`, { name: detail.name }),
      text: t(text),
      confirmLabel: t(`${kind}.action`),
      cancelLabel: t('common.cancel'),
      kind: 'destructive',
    });
    if (!confirmed) return;
    if (!this.online()) return this.feedback.offline();
    const userId = this.userId();
    try {
      this.leaving = true;
      await this.households.leave(detail.id, dissolve);
      // The session ended while the households were read again; the app has already moved on.
      if (this.userId() !== userId) return;
      this.feedback.done(`${kind}.done`, { name: detail.name });
      this.go(HOME_URL);
    } catch (error) {
      this.leaving = false;
      const signedInAgain =
        hasErrorCode(error, ErrorCode.UNAUTHENTICATED) && this.userId() === userId;
      // After D02 nothing is left or deleted by itself; the user decides again (ADR 0005).
      if (signedInAgain) {
        const othersStay = text === 'household.leave.text';
        const key = othersStay ? 'household.stillMember' : 'household.stillExists';
        return this.feedback.notice(key, { name: detail.name });
      }
      await this.feedback.failed(error);
    }
  }

  /**
   * What leaving means. The household goes with its last member: nothing stays, and no invitation
   * leads back. Others may have left since the page was loaded, so the members are read again; if
   * that fails, the text names the deletion as possible. Null when there is nothing to ask any more:
   * the page was left, shows another household, or the action was chosen again.
   */
  private async leaveText(id: string): Promise<string | null> {
    const request = ++this.leaveRequest;
    const members = await this.households.members(id).catch(() => null);
    const current = request === this.leaveRequest && this.data()?.detail.id === id;
    if (!current || this.destroyRef.destroyed) return null;
    if (!members) return 'household.leave.perhapsLastText';
    this.data.update((data) => data && { ...data, members });
    return members.length === 1 ? 'household.leave.lastText' : 'household.leave.text';
  }

  /** B20; S13 reads the invitations again when it closes. */
  protected async invite(): Promise<void> {
    const current = this.data();
    if (!current) return;
    const data: InviteSheetData = {
      household: current.detail,
      signupAllowed: current.signupAllowed,
    };
    await this.sheet.open<boolean>(InviteSheet, data, {
      title: this.transloco.translate('household.invite.action'),
    }).closed;
    this.retry();
  }

  /** B21; S13 reads the invitations again when it closes. */
  protected async openInvitation(invitation: HouseholdInvitationInfo): Promise<void> {
    const current = this.data();
    if (!current) return;
    const data: InvitationSheetData = {
      household: current.detail,
      invitation,
      signupAllowed: current.signupAllowed,
    };
    await this.sheet.open<boolean>(InvitationSheet, data, {
      title: this.transloco.translate('household.invitation.title'),
    }).closed;
    this.retry();
  }

  /** B22; S13 reads the household again when it closes. */
  protected async openMember(member: HouseholdMemberInfo): Promise<void> {
    const household = this.data()?.detail;
    if (!household) return;
    const data: MemberSheetData = { household, member };
    await this.sheet.open<boolean>(MemberSheet, data, {
      title: this.transloco.translate('household.member.title'),
    }).closed;
    this.retry();
  }

  /** A section saved a change: show the household as the server returned it. */
  protected updated(detail: HouseholdDetail): void {
    this.data.update((data) => data && { ...data, detail });
  }

  protected openSwitch(): void {
    this.switchOpen.set(true);
    void this.actions.loadList();
  }

  protected go(url: string): void {
    void this.router.navigateByUrl(url);
  }

  /**
   * “Tokyo, UTC+9” of the time zone that counts; an answer kept for offline by an older version has
   * none.
   */
  protected zoneText(stored: string | undefined): string {
    const { city, offset } = this.zones.option(knownTimeZone(stored), this.now());
    return `${city}, ${offset}`;
  }

  /** "Manager", or "Member · Can edit" / "Member · View only". */
  protected memberLine(
    member: HouseholdMemberInfo,
    t: (key: string, params?: Record<string, unknown>) => string,
  ): string {
    if (member.role === 'admin') return t('household.role.admin');
    return t('household.memberLine', {
      role: t('household.role.member'),
      permission: t(member.canEdit ? 'household.canEdit' : 'household.viewOnly'),
    });
  }

  /** Reads the household again, e.g. after a sheet changed it. */
  protected async load(id: string): Promise<void> {
    const load = ++this.loads;
    this.loadError.set(null);
    if (this.data()?.detail.id !== id) this.data.set(null);
    try {
      const [detail, members] = await Promise.all([
        this.households.detail(id),
        this.households.members(id),
      ]);
      const invitations = canPerform(detail, 'invitations.manage')
        ? await this.openInvitations(id)
        : NO_INVITATIONS;
      if (load === this.loads) this.data.set({ detail, members, ...invitations });
    } catch (error) {
      if (load !== this.loads) return;
      if (isGone(error)) {
        this.leaving = true;
        await this.feedback.gone();
        this.go(HOME_URL);
        return;
      }
      this.loadError.set(toApiError(error));
    }
  }

  /** `null` without a connection: they are never kept on the device (ADR 0028). */
  private async openInvitations(id: string): Promise<Invitations> {
    try {
      const { items, signupAllowed } = await this.households.invitations(id);
      return {
        invitations: items.filter(({ status }) => OPEN_STATUSES.has(status)),
        signupAllowed,
      };
    } catch (error) {
      if (isUnanswered(error)) return { invitations: null, signupAllowed: null };
      throw error;
    }
  }
}
