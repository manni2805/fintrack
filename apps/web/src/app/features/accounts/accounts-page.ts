import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { Router } from '@angular/router';
import { type AccountInfo, BALANCE_CHECK_DAYS } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnAvatar } from '@manni2805/pane/avatar';
import { PnBadge } from '@manni2805/pane/badge';
import { PnButton } from '@manni2805/pane/button';
import { PnEmptyState } from '@manni2805/pane/empty-state';
import { PnIconButton } from '@manni2805/pane/icon-button';
import { PnIconGroup } from '@manni2805/pane/icon-group';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PnSectionHeader } from '@manni2805/pane/section-header';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { PnStat } from '@manni2805/pane/stat';
import { PnStatGroup } from '@manni2805/pane/stat-group';
import { PnTooltip } from '@manni2805/pane/tooltip';
import { bankInitials } from '../../building-blocks/bank-logo/bank-logo';
import { HouseholdSwitcher } from '../../building-blocks/household-switcher/household-switcher';
import { LoadProblem } from '../../building-blocks/load-problem/load-problem';
import { delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { OfflineBanner } from '../../building-blocks/offline-banner/offline-banner';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { AccountsService } from '../../core/accounts/accounts.service';
import { BanksService } from '../../core/banks/banks.service';
import { HOME_URL } from '../../core/auth/session.service';
import { BookingsService } from '../../core/bookings/bookings.service';
import { FormatService } from '../../core/format/format.service';
import { GoalsService } from '../../core/goals/goals.service';
import { HouseholdsService } from '../../core/households/households.service';
import { Connectivity } from '../../core/network/connectivity';
import { readAgain } from '../../core/network/read-again';
import { BookingLink } from '../bookings/booking-link';
import { HouseholdActions } from '../household/household-actions';
import { NotificationBell } from '../notifications/notification-bell';
import { AccountActions } from './account-actions';
import { ACCOUNT_ICONS, accountBank } from './account-view';

/** What a page that opens S07 may hand over in the navigation: where Back on S07 leads instead of S06. */
export interface AccountsPageState {
  accountsUrl?: string;
}

/**
 * S06 · Accounts: the accounts of the active household with their total. “Check balance” comes from
 * the shared `needsBalanceCheck()`. The page reads the list whenever it opens or the household
 * changes; a member who cannot see the accounts finds a page that does not exist (404, ADR 0011).
 * “All transactions” (S08) is there once something was booked, for members who can see the goals.
 */
@Component({
  selector: 'ft-accounts-page',
  imports: [
    HouseholdSwitcher,
    LoadProblem,
    NotificationBell,
    OfflineBanner,
    PageHeader,
    PnAvatar,
    PnBadge,
    PnButton,
    PnEmptyState,
    PnIconButton,
    PnIconGroup,
    PnList,
    PnListRow,
    PnSectionHeader,
    PnSkeleton,
    PnStat,
    PnStatGroup,
    PnTooltip,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <ft-page-header large [title]="t('nav.accounts')">
        <ft-household-switcher
          pnSubtitle
          [households]="households.households()"
          [activeId]="households.activeId() ?? ''"
          [offline]="!online()"
          (opened)="actions.loadList()"
          (choose)="actions.switchTo($event)"
          (create)="actions.create()"
        />
        <pn-icon-group pnTrailing [label]="t('nav.accounts')">
          <ft-notification-bell />
          @if (mayAdd()) {
            <pn-tooltip side="start" [label]="t('account.add')">
              <button
                pnIconButton
                variant="plain"
                icon="plus"
                aria-haspopup="dialog"
                [label]="t('account.add')"
                (click)="accountActions.add()"
              ></button>
            </pn-tooltip>
          }
        </pn-icon-group>
      </ft-page-header>
      <div class="ft-page">
        @if (accounts.list(); as list) {
          @if (!online()) {
            <ft-offline-banner />
          } @else if (accounts.error(); as error) {
            <ft-load-problem [error]="error" (retry)="load()" />
          }
          @if (list.length === 0) {
            <pn-empty-state icon="wallet" [title]="t('empty.accounts.title')">
              @if (mayAdd()) {
                {{ t('empty.accounts.body') }}
              }
              @if (mayAdd()) {
                <button
                  pnButton
                  pnAction
                  variant="filled"
                  type="button"
                  aria-haspopup="dialog"
                  (click)="accountActions.add()"
                >
                  {{ t('account.add') }}
                </button>
              }
            </pn-empty-state>
          } @else {
            <section>
              <pn-section-header [title]="t('account.totalBalance')" />
              <pn-stat-group>
                <pn-stat
                  [label]="t('account.all')"
                  [hint]="t('account.oldestBalance', { date: format.date(oldest()) })"
                >
                  <span pnValue>{{ format.money(total()) }}</span>
                </pn-stat>
                <pn-stat
                  class="ft-wide-only"
                  [label]="t('nav.accounts')"
                  [hint]="t('account.banks', { n: banks() })"
                >
                  <span pnValue>{{ list.length }}</span>
                </pn-stat>
                <pn-stat
                  class="ft-wide-only"
                  [label]="t('account.upToDate')"
                  [hint]="t('account.upToDateHint', { days: checkDays })"
                >
                  <span pnValue>{{
                    t('account.upToDateOf', { n: upToDate(), total: list.length })
                  }}</span>
                </pn-stat>
              </pn-stat-group>
            </section>
            <pn-list [footer]="t('account.manualNote')">
              @for (account of list; track account.id) {
                @let bank = bankOf(account);
                <pn-list-row
                  chevron
                  [title]="account.name"
                  [icon]="bank ? undefined : icons[account.type]"
                  (click)="go('/accounts/' + account.id)"
                >
                  @if (bank) {
                    <pn-avatar
                      pnIcon
                      shape="square"
                      [initials]="initials(bank)"
                      [src]="logos.logoOf(account.bankKey)"
                    />
                  }
                  <span pnSubtitle>
                    {{ bank ?? t('account.type.' + account.type) }}
                    @if (accounts.needsCheck(account)) {
                      <pn-badge tone="warning">{{ t('account.checkBalance') }}</pn-badge>
                    }
                  </span>
                  <span pnValue>{{ format.money(account.balanceCents) }}</span>
                </pn-list-row>
              }
            </pn-list>
            @if (hasBookings()) {
              <pn-list>
                <pn-list-row
                  chevron
                  icon="arrow-left-right"
                  [title]="t('transaction.all')"
                  (click)="link.openList()"
                />
              </pn-list>
            }
          }
        } @else if (accounts.error(); as error) {
          <ft-load-problem [error]="error" (retry)="load()" (back)="go(homeUrl)" />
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
export class AccountsPage {
  protected readonly accounts = inject(AccountsService);
  protected readonly households = inject(HouseholdsService);
  protected readonly actions = inject(HouseholdActions);
  protected readonly accountActions = inject(AccountActions);
  protected readonly format = inject(FormatService);
  protected readonly online = inject(Connectivity).online;
  protected readonly link = inject(BookingLink);
  private readonly bookings = inject(BookingsService);
  private readonly goals = inject(GoalsService);
  private readonly router = inject(Router);

  protected readonly homeUrl = HOME_URL;
  protected readonly checkDays = BALANCE_CHECK_DAYS;
  protected readonly icons = ACCOUNT_ICONS;
  protected readonly bankOf = accountBank;
  protected readonly initials = bankInitials;
  protected readonly logos = inject(BanksService);

  /** Without the right to create accounts the action is missing (ADR 0011). */
  protected readonly mayAdd = computed(
    () => this.accounts.list() !== null && this.accounts.can('accounts.create'),
  );
  private readonly list = computed<AccountInfo[]>(() => this.accounts.list() ?? []);
  protected readonly total = computed(() =>
    this.list().reduce((sum, account) => sum + account.balanceCents, 0),
  );
  /** When the balance that was not set for the longest time was set (ISO 8601 sorts as text). */
  protected readonly oldest = computed(() =>
    this.list().reduce(
      (oldest, { balanceUpdatedAt }) => (balanceUpdatedAt < oldest ? balanceUpdatedAt : oldest),
      this.list()[0]?.balanceUpdatedAt ?? '',
    ),
  );
  protected readonly banks = computed(
    () =>
      new Set(
        this.list()
          .map(accountBank)
          .filter((bank) => bank !== null),
      ).size,
  );
  protected readonly upToDate = computed(
    () => this.list().filter((account) => this.accounts.isUpToDate(account)).length,
  );
  protected readonly skeleton = delayedLoading(
    computed(() => this.accounts.list() === null && this.accounts.error() === null),
  );

  /** The household in which something was booked, as far as the user can see it. */
  private readonly bookedIn = signal<string | null>(null);
  protected readonly hasBookings = computed(
    () => this.goals.allowed() && this.bookedIn() === this.households.activeId(),
  );

  constructor() {
    readAgain(() => {
      this.load();
      const householdId = this.households.activeId();
      if (householdId && this.goals.allowed()) void this.findBookings(householdId);
    });
    effect(() => {
      if (this.households.activeId()) untracked(() => this.load());
    });
    effect(() => {
      const householdId = this.households.activeId();
      if (householdId && this.goals.allowed()) untracked(() => void this.findBookings(householdId));
    });
  }

  /** The years with bookings are the smallest answer that says whether there are any. */
  private async findBookings(householdId: string): Promise<void> {
    // The row is only a shortcut: without an answer it is missing.
    const years = await this.bookings.years(householdId).catch(() => []);
    if (years.length > 0) this.bookedIn.set(householdId);
  }

  protected load(): void {
    void this.accounts.load();
  }

  protected go(url: string): void {
    void this.router.navigateByUrl(url);
  }
}
