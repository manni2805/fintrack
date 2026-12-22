import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import type { AdminUserInfo } from '@fintrack/shared';
import { ErrorCode } from '@fintrack/shared/error-code';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnAvatar } from '@manni2805/pane/avatar';
import { PnBadge } from '@manni2805/pane/badge';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnCard } from '@manni2805/pane/card';
import { PnDialog } from '@manni2805/pane/dialog';
import { PnIconGroup } from '@manni2805/pane/icon-group';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PnToast } from '@manni2805/pane/toast';
import { bankInitials } from '../../building-blocks/bank-logo/bank-logo';
import { errorFocus } from '../../building-blocks/error-focus/error-focus';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { PageFocus } from '../../building-blocks/page-focus/page-focus';
import { PageHeader } from '../../building-blocks/page-header/page-header';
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
import { NotificationBell } from '../notifications/notification-bell';
import { type AccountAction, AccountActionSheet } from './account-action-sheet';
import { AdminRead } from './admin-read';
import { AdminState } from './admin-state';

/** What S32 does itself; the actions that need the password are in B34. */
type UserAction = 'signOut' | 'deactivate' | 'activate';

/** Whether the account is as the action leaves it. */
const REACHED: Record<UserAction, (user: AdminUserInfo) => boolean> = {
  signOut: ({ sessionCount }) => sessionCount === 0,
  deactivate: ({ deactivated }) => deactivated,
  activate: ({ deactivated }) => !deactivated,
};

/**
 * S32 · User (`/admin/users/:userId`): the state of one account, and what the administrator can do
 * for or with it (ADR 0030). For the own account there is only the way to the profile.
 *
 * After every action the user is read again, so the page shows what is true and not what was meant.
 * That also settles a lost answer: if the account is as wanted, the action has worked. Nothing is ever
 * sent again by itself; “Retry” does it.
 */
@Component({
  selector: 'ft-user-page',
  imports: [
    AccountActionSheet,
    AdminState,
    NotificationBell,
    PageHeader,
    PnAvatar,
    PnBadge,
    PnBanner,
    PnButton,
    PnCard,
    PnIconGroup,
    PnList,
    PnListRow,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <ft-page-header [title]="t('admin.users.title')" (navigate)="toList()">
        <pn-icon-group pnTrailing [label]="t('admin.users.title')">
          <ft-notification-bell />
        </pn-icon-group>
      </ft-page-header>
      <div class="ft-page">
        <ft-admin-state
          height="320"
          hintId="ft-user-offline"
          notFound="admin.user.notFound"
          [read]="read"
          (back)="toList()"
        >
          @if (read.data(); as user) {
            <pn-card class="ft-member-head">
              <pn-avatar size="lg" [initials]="initials(user.name)" />
              <div>
                <h2 class="t-headline">{{ user.name }}</h2>
                <p class="t-footnote ft-muted">{{ user.email }}</p>
                @if (user.isInstanceAdmin || user.deactivated) {
                  <span class="ft-user-badges">
                    @if (user.isInstanceAdmin) {
                      <pn-badge tone="accent">{{ t('admin.users.administrator') }}</pn-badge>
                    }
                    @if (user.deactivated) {
                      <pn-badge tone="warning">{{ t('admin.users.deactivated') }}</pn-badge>
                    }
                  </span>
                }
              </div>
            </pn-card>
            <pn-list
              [header]="t('admin.user.account')"
              [footer]="isSelf() ? undefined : t('admin.user.noFinancialData')"
            >
              <pn-list-row>
                <span pnTitle class="ft-row-title-wrap">{{ t('admin.user.created') }}</span>
                <span pnValue>{{ format.date(user.createdAt) }}</span>
              </pn-list-row>
              <pn-list-row>
                <span pnTitle class="ft-row-title-wrap">{{ t('admin.user.lastSignIn') }}</span>
                <span pnValue>{{
                  user.lastSignInAt
                    ? format.relativeDay(user.lastSignInAt) + ', ' + format.time(user.lastSignInAt)
                    : t('admin.user.never')
                }}</span>
              </pn-list-row>
              <pn-list-row>
                <span pnTitle class="ft-row-title-wrap">{{ t('admin.user.signInMethod') }}</span>
                <span pnValue>{{
                  t(user.signInMethod ? 'admin.user.password' : 'admin.user.withoutPassword')
                }}</span>
              </pn-list-row>
              <pn-list-row>
                <span pnTitle class="ft-row-title-wrap">{{ t('admin.user.mfa') }}</span>
                <span pnValue>{{ t(user.mfaEnabled ? 'profile.mfaOn' : 'profile.mfaOff') }}</span>
              </pn-list-row>
              <pn-list-row>
                <span pnTitle class="ft-row-title-wrap">{{ t('admin.user.devices') }}</span>
                <span pnValue>{{ format.count(user.sessionCount) }}</span>
              </pn-list-row>
              <pn-list-row>
                <span pnTitle class="ft-row-title-wrap">{{ t('admin.user.households') }}</span>
                <span pnValue>{{ format.count(user.householdCount) }}</span>
              </pn-list-row>
            </pn-list>
            @if (isSelf()) {
              <pn-banner tone="info" [title]="t('admin.user.you.title')">
                {{ t('admin.user.you.body') }}
              </pn-banner>
            } @else {
              @if (problem(); as failed) {
                <pn-banner
                  tone="danger"
                  [title]="t('error.notSaved.title')"
                  [action]="online() ? { label: t('common.retry'), onClick: retry } : undefined"
                >
                  {{ t(failed.message.key, failed.message.params) }}
                </pn-banner>
              }
              <pn-list [header]="t('admin.user.access')">
                @if (user.signInMethod && !user.deactivated) {
                  <pn-list-row
                    icon="key"
                    chevron
                    [subtitle]="t('admin.action.link.hint')"
                    [disabled]="!online()"
                    (click)="openAction('link')"
                    ><span pnTitle class="ft-row-title-wrap">{{
                      t('admin.action.link.title')
                    }}</span></pn-list-row
                  >
                }
                @if (user.mfaEnabled) {
                  <pn-list-row
                    icon="shield"
                    chevron
                    [subtitle]="t('admin.action.reset.hint')"
                    [disabled]="!online()"
                    (click)="openAction('reset')"
                    ><span pnTitle class="ft-row-title-wrap">{{
                      t('admin.action.reset.title')
                    }}</span></pn-list-row
                  >
                }
                @if (user.sessionCount > 0) {
                  <pn-list-row icon="logout" chevron [disabled]="!online()" (click)="signOut(user)"
                    ><span pnTitle class="ft-row-title-wrap">{{
                      t('admin.user.signOut.action')
                    }}</span></pn-list-row
                  >
                } @else {
                  <pn-list-row icon="logout" [subtitle]="t('admin.user.signOut.none')"
                    ><span pnTitle class="ft-row-title-wrap">{{
                      t('admin.user.signOut.action')
                    }}</span></pn-list-row
                  >
                }
              </pn-list>
              <div class="ft-stack">
                <!-- One button for both, so the focus stays on it. -->
                <button
                  pnButton
                  variant="tinted"
                  size="lg"
                  block
                  type="button"
                  [icon]="user.deactivated ? 'check-circle' : 'lock'"
                  [loading]="showBusy()"
                  [disabled]="!online()"
                  [attr.aria-describedby]="online() ? null : 'ft-user-offline'"
                  (click)="user.deactivated ? run('activate', user) : deactivate(user)"
                >
                  {{
                    t(
                      user.deactivated
                        ? 'admin.user.activate.action'
                        : 'admin.user.deactivate.action'
                    )
                  }}
                </button>
                <button
                  pnButton
                  variant="destructive"
                  size="lg"
                  block
                  type="button"
                  icon="trash"
                  [disabled]="!online()"
                  [attr.aria-describedby]="online() ? null : 'ft-user-offline'"
                  (click)="openAction('delete')"
                >
                  {{ t('admin.action.delete.title') }}
                </button>
              </div>
              <ft-account-action-sheet
                [user]="user"
                [action]="action()"
                [(open)]="actionOpen"
                (changed)="readAgain()"
                (gone)="read.gone($event)"
                (deleted)="leaveDeleted()"
              />
            }
          }
        </ft-admin-state>
      </div>
    </ng-container>
  `,
})
export class UserPage {
  private readonly admin = inject(AdminService);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly dialog = inject(PnDialog);
  private readonly toast = inject(PnToast);
  private readonly transloco = inject(TranslocoService);
  private readonly focus = inject(PageFocus);
  private readonly focusAgain = errorFocus();
  private readonly destroyRef = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);
  protected readonly format = inject(FormatService);
  protected readonly online = inject(Connectivity).online;
  protected readonly initials = bankInitials;

  private readonly params = toSignal(inject(ActivatedRoute).paramMap, { requireSync: true });
  private readonly id = computed(() => this.params().get('userId') ?? '');
  protected readonly read = new AdminRead<AdminUserInfo>(() => this.admin.user(this.id()), this.id);
  protected readonly isSelf = computed(() => this.read.data()?.id === this.session.user()?.id);

  private readonly busy = signal<UserAction | null>(null);
  protected readonly showBusy = delayedLoading(
    computed(() => this.busy() !== null && this.busy() !== 'signOut'),
    LOADING_DELAY.button,
  );
  private readonly failure = signal<{
    id: string;
    action: UserAction;
    message: Message;
  } | null>(null);
  /** What did not work, until the account is as it was wanted, however that came about. */
  protected readonly problem = computed(() => {
    const failed = this.failure();
    const user = this.read.data();
    if (!failed || !user || failed.id !== user.id) return null;
    return REACHED[failed.action](user) ? null : failed;
  });

  protected readonly action = signal<AccountAction>('link');
  protected readonly actionOpen = signal(false);

  protected openAction(action: AccountAction): void {
    this.action.set(action);
    this.actionOpen.set(true);
  }

  /** After B34, whose row may be gone then. */
  protected async readAgain(): Promise<void> {
    await this.read.load();
    this.focus.keep();
  }

  /** Back must not lead to an account that does not exist any more. */
  protected async leaveDeleted(): Promise<void> {
    await this.router.navigateByUrl('/admin/users', { replaceUrl: true });
    this.focus.keep();
  }

  protected toList(): void {
    void this.router.navigateByUrl('/admin/users');
  }

  protected async signOut(user: AdminUserInfo): Promise<void> {
    await this.confirm('signOut', user, 'primary');
  }

  protected async deactivate(user: AdminUserInfo): Promise<void> {
    await this.confirm('deactivate', user, 'destructive');
  }

  protected readonly retry = (): void => {
    const failed = this.problem();
    const user = this.read.data();
    if (failed && user) void this.run(failed.action, user);
  };

  private async confirm(
    action: 'signOut' | 'deactivate',
    user: AdminUserInfo,
    kind: 'primary' | 'destructive',
  ): Promise<void> {
    const pressed = this.document.activeElement;
    const t = (key: string, params = {}) =>
      this.transloco.translate<string>(`admin.user.${action}.${key}`, params);
    const confirmed = await this.dialog.confirm({
      title: t('title'),
      text: t('text', { name: user.name }),
      confirmLabel: t('confirm'),
      cancelLabel: this.transloco.translate('common.cancel'),
      kind,
    });
    if (confirmed) await this.run(action, user, pressed);
  }

  protected async run(
    action: UserAction,
    user: AdminUserInfo,
    pressed = this.document.activeElement,
  ): Promise<void> {
    if (this.busy() || !this.online() || !this.read.allowed()) return;
    this.busy.set(action);
    this.failure.set(null);
    try {
      await this.settle(action, user);
    } finally {
      this.busy.set(null);
      // Back to what was pressed; if it is gone, to the title.
      if (pressed instanceof HTMLElement && pressed.isConnected) this.focusAgain(pressed);
      this.focus.keep();
    }
  }

  private async settle(action: UserAction, user: AdminUserInfo): Promise<void> {
    const shown = () => !this.destroyRef.destroyed && this.id() === user.id;
    let error: ApiError | null = null;
    try {
      await this.admin[action](user.id);
    } catch (thrown) {
      error = toApiError(thrown);
    }
    // Somebody else is here now, or nobody.
    if (error instanceof SessionOverError || !this.read.allowed()) return;
    if (error?.status === 404) {
      if (shown()) this.read.gone(error);
      return;
    }
    if (shown()) await this.read.load();
    const now = shown() ? this.read.data() : null;
    if (error === null || (error.code === null && now && REACHED[action](now))) {
      this.say(`admin.user.${action}.done`, 'success');
      return;
    }
    const message = hasErrorCode(error, ErrorCode.UNAUTHENTICATED)
      ? { key: 'admin.user.signedInAgain', params: {} }
      : errorMessage(error);
    if (shown()) this.failure.set({ id: user.id, action, message });
    else this.say(message.key, 'danger', message.params);
  }

  private say(key: string, tone: 'success' | 'danger', params: Record<string, unknown> = {}): void {
    this.toast.show(this.transloco.translate(key, params), { tone });
  }
}
