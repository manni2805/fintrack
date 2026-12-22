import { Location } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import {
  type AccountInfo,
  BALANCE_CHECK_DAYS,
  type BookingInfo,
  type GoalInfo,
} from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnAvatar } from '@manni2805/pane/avatar';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnDialogComponent } from '@manni2805/pane/dialog';
import { PnIconButton } from '@manni2805/pane/icon-button';
import { PnIconGroup } from '@manni2805/pane/icon-group';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { type PnMenuItem, PnMenu, PnMenuTrigger } from '@manni2805/pane/menu';
import { PnSectionHeader } from '@manni2805/pane/section-header';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { PnStat } from '@manni2805/pane/stat';
import { PnTooltip } from '@manni2805/pane/tooltip';
import { bankInitials } from '../../building-blocks/bank-logo/bank-logo';
import { BookingRows } from '../../building-blocks/booking-rows/booking-rows';
import { LoadProblem } from '../../building-blocks/load-problem/load-problem';
import { delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { OfflineBanner } from '../../building-blocks/offline-banner/offline-banner';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { AccountsService } from '../../core/accounts/accounts.service';
import { BanksService } from '../../core/banks/banks.service';
import { BookingsService } from '../../core/bookings/bookings.service';
import { FormatService } from '../../core/format/format.service';
import { HouseholdRecordPage } from '../../core/households/household-record';
import { Connectivity } from '../../core/network/connectivity';
import { LanguageService } from '../../i18n/language.service';
import { BookingLink } from '../bookings/booking-link';
import { NotificationBell } from '../notifications/notification-bell';
import { AccountActions, type AccountInUse } from './account-actions';
import type { AccountsPageState } from './accounts-page';
import { ACCOUNT_ICONS, accountBank } from './account-view';

/** What belongs to the savings goals of an account; `null` for a member who cannot see the goals. */
interface AccountGoals {
  goals: GoalInfo[];
  bookings: BookingInfo[];
}

/**
 * S07 · Account: the balance, details, savings goals and last bookings of one account. An account
 * the user cannot see does not exist (404, ADR 0011).
 */
@Component({
  selector: 'ft-account-page',
  imports: [
    BookingRows,
    LoadProblem,
    NotificationBell,
    OfflineBanner,
    PageHeader,
    PnAvatar,
    PnBanner,
    PnButton,
    PnDialogComponent,
    PnIconButton,
    PnIconGroup,
    PnList,
    PnListRow,
    PnMenu,
    PnMenuTrigger,
    PnSectionHeader,
    PnSkeleton,
    PnStat,
    PnTooltip,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <ft-page-header [title]="account()?.name ?? t('nav.accounts')" (navigate)="goToList()">
        <pn-icon-group pnTrailing [label]="t('filter.account')">
          <ft-notification-bell />
          @if (menuItems().length > 0) {
            <pn-tooltip side="start" [label]="t('common.moreActions')">
              <button
                pnIconButton
                variant="plain"
                icon="more"
                [label]="t('common.moreActions')"
                [pnMenuTrigger]="menu"
              ></button>
              <!-- Only with its trigger: without one Pane shows a menu in place. -->
              <pn-menu #menu [label]="account()?.name ?? t('nav.accounts')" [items]="menuItems()" />
            </pn-tooltip>
          }
        </pn-icon-group>
      </ft-page-header>
      <pn-dialog
        [title]="t('account.delete.blockedTitle', { name: account()?.name ?? '' })"
        [open]="inUseOpen()"
        [actions]="[{ label: t('account.delete.understood'), onClick: closeInUse }]"
        (closed)="closeInUse()"
      >
        @if (inUse()?.goals?.length) {
          {{ t('account.delete.blockedGoals') }}
          <ul class="ft-dialog-list" role="list">
            @for (goal of inUse()?.goals; track goal.id) {
              <li>{{ goal.name }}</li>
            }
          </ul>
        } @else {
          {{ t('account.delete.blockedHidden') }}
        }
      </pn-dialog>
      <div class="ft-page">
        @if (account(); as current) {
          @if (!online()) {
            <ft-offline-banner />
          }
          @if (accounts.needsCheck(current)) {
            <pn-banner
              tone="warning"
              [title]="t('account.checkBalance')"
              [action]="
                mayChangeBalance()
                  ? { label: t('account.changeBalance'), onClick: changeBalance }
                  : undefined
              "
              [secondaryAction]="
                mayChangeBalance() ? { label: t('account.ignore'), onClick: ignore } : undefined
              "
            >
              {{ t('account.checkBalanceText', { days: checkDays }) }}
            </pn-banner>
          }
          <div class="ft-stack">
            <pn-stat
              [label]="t('account.balance')"
              [hint]="
                t('account.lastChanged', { when: format.relativeDay(current.balanceUpdatedAt) })
              "
            >
              <span pnValue>{{ format.money(current.balanceCents) }}</span>
            </pn-stat>
            @if (mayChangeBalance()) {
              <button
                pnButton
                variant="filled"
                size="lg"
                block
                type="button"
                aria-haspopup="dialog"
                (click)="changeBalance()"
              >
                {{ t('account.changeBalance') }}
              </button>
            }
          </div>
          <section>
            <pn-section-header [title]="t('account.details')" />
            <pn-list>
              <pn-list-row [icon]="icons[current.type]" [title]="t('account.field.type')">
                <span pnValue>{{ t('account.type.' + current.type) }}</span>
              </pn-list-row>
              @if (bankOf(current); as bank) {
                <pn-list-row [title]="t('account.field.bank')">
                  <pn-avatar
                    pnIcon
                    shape="square"
                    [initials]="initials(bank)"
                    [src]="logos.logoOf(current.bankKey)"
                  />
                  <span pnValue>{{ bank }}</span>
                </pn-list-row>
              }
            </pn-list>
          </section>
          @if (parts(); as shown) {
            <section>
              <pn-section-header [title]="t('account.goals')" />
              <pn-list [footer]="shown.goals.length ? undefined : t('account.noGoals')">
                @for (goal of shown.goals; track goal.id) {
                  <pn-list-row
                    chevron
                    [icon]="goal.icon"
                    [title]="goal.name"
                    [subtitle]="
                      t('goal.amountOfTarget', {
                        saved: format.money(goal.savedCents),
                        target: format.money(goal.targetCents),
                      })
                    "
                    (click)="open(goal)"
                  />
                }
              </pn-list>
            </section>
            <section>
              <pn-section-header
                [title]="t('account.recent')"
                [showAll]="shown.bookings.length ? t('transaction.several') : undefined"
                (showAllClick)="link.openList({ accountId: [current.id] })"
              />
              <ft-booking-rows
                [bookings]="shown.bookings"
                [goalNames]="goalNames()"
                [footer]="shown.bookings.length ? undefined : t('empty.transactions.title')"
                (open)="link.open($event)"
              />
            </section>
          }
        } @else if (!error()) {
          <div [attr.aria-busy]="true">
            @if (skeleton()) {
              <pn-skeleton variant="block" height="96" />
            }
          </div>
        }
        @if (error(); as problem) {
          <ft-load-problem [error]="problem" (retry)="load()" (back)="goToList()" />
        }
      </div>
    </ng-container>
  `,
})
export class AccountPage {
  protected readonly accounts = inject(AccountsService);
  private readonly actions = inject(AccountActions);
  private readonly transloco = inject(TranslocoService);
  private readonly language = inject(LanguageService);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  protected readonly link = inject(BookingLink);
  protected readonly format = inject(FormatService);
  protected readonly online = inject(Connectivity).online;
  private readonly page = new HouseholdRecordPage<AccountInfo, AccountGoals>({
    get: (id) => this.accounts.get(id),
    parts: async (account) => {
      const [goals, bookings] = await Promise.all([
        this.accounts.goals(account),
        this.accounts.recentBookings(account),
      ]);
      return goals && bookings && { goals, bookings };
    },
    listUrl: '/accounts',
  });

  protected readonly checkDays = BALANCE_CHECK_DAYS;
  protected readonly bankOf = accountBank;
  protected readonly icons = ACCOUNT_ICONS;
  protected readonly initials = bankInitials;
  protected readonly logos = inject(BanksService);
  protected readonly account = this.page.record;
  /** `null` until they are loaded, and for a member who cannot see the goals. */
  protected readonly parts = this.page.parts;
  protected readonly error = this.page.error;
  /** Actions without permission are missing (ADR 0011). */
  protected readonly mayChangeBalance = computed(() => {
    const account = this.account();
    return account !== null && this.accounts.can('balances.set', account);
  });
  /** "More actions"; View (B23) and Layout (B24) follow with their sheets. */
  protected readonly menuItems = computed<PnMenuItem[]>(() => {
    this.language.lang();
    const account = this.account();
    if (!account) return [];
    const t = (key: string) => this.transloco.translate(key);
    const items: PnMenuItem[] = [];
    if (this.accounts.can('accounts.update', account)) {
      items.push({ label: t('account.edit'), icon: 'edit', onSelect: () => void this.edit() });
    }
    if (this.mayChangeBalance()) {
      items.push({
        label: t('account.changeBalance'),
        icon: 'wallet',
        onSelect: () => void this.changeBalance(),
      });
    }
    if (this.accounts.can('accounts.update', account)) {
      items.push({
        label: t('account.delete.action'),
        icon: 'trash',
        destructive: true,
        onSelect: () => void this.remove(),
      });
    }
    return items;
  });
  protected readonly goalNames = computed(
    () => new Map(this.parts()?.goals.map(({ id, name }) => [id, name])),
  );
  /** Why the account cannot be deleted; kept while the dialog closes. */
  protected readonly inUse = signal<AccountInUse | null>(null);
  protected readonly inUseOpen = signal(false);
  protected readonly skeleton = delayedLoading(this.page.loading);

  constructor() {
    // “Undo” after a delete on S05, which led back here.
    const restored = inject(BookingsService).restored;
    restored.pipe(takeUntilDestroyed()).subscribe(({ goals }) => {
      if (goals.some(({ accountId }) => accountId === this.account()?.id)) this.load();
    });
  }

  protected open({ id }: GoalInfo): void {
    void this.router.navigateByUrl(`/goals/${id}`);
  }

  protected load(): void {
    void this.page.load();
  }

  private async remove(): Promise<void> {
    const account = this.account();
    if (!account) return;
    const result = await this.actions.remove(account);
    if (!this.page.shows(account)) return;
    if (result === 'deleted') this.goToList();
    else if (result === 'gone') await this.page.load();
    else if (result) {
      this.inUse.set(result);
      this.inUseOpen.set(true);
    }
  }
  protected readonly closeInUse = (): void => this.inUseOpen.set(false);
  private edit(): Promise<void> {
    return this.page.run((account) => this.actions.edit(account));
  }
  protected readonly changeBalance = (): Promise<void> =>
    this.page.run((account) => this.actions.changeBalance(account));
  protected readonly ignore = (): Promise<void> =>
    this.page.run((account) => this.actions.ignoreCheck(account));

  /** S06, or the page that handed its address over (S18). */
  protected goToList(): void {
    const { accountsUrl } = (this.location.getState() ?? {}) as AccountsPageState;
    if (accountsUrl) void this.router.navigateByUrl(accountsUrl);
    else this.page.goToList();
  }
}
