import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import {
  ACCOUNT_SECTIONS,
  type AccountInfo,
  type AccountSection,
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
import { HouseholdsService } from '../../core/households/households.service';
import { Connectivity } from '../../core/network/connectivity';
import { readPageViews } from '../../core/page-views/page-views.service';
import { LanguageService } from '../../i18n/language.service';
import { BookingLink } from '../bookings/booking-link';
import { NotificationBell } from '../notifications/notification-bell';
import { NothingSelected } from '../view/nothing-selected';
import { ViewActions } from '../view/view-actions';
import { AccountActions, type AccountInUse } from './account-actions';
import { ACCOUNT_ICONS, accountBank } from './account-view';

/** What belongs to the savings goals of an account; `null` for a member who cannot see the goals. */
interface AccountGoals {
  goals: GoalInfo[];
  bookings: BookingInfo[];
}

/**
 * S07 · Account: the balance, details, savings goals and last bookings of one account. An account
 * the user cannot see does not exist (404, ADR 0011). “View” (B23) chooses the sections for all
 * accounts of the household; until that choice is known the page shows none of them.
 */
@Component({
  selector: 'ft-account-page',
  imports: [
    BookingRows,
    LoadProblem,
    NothingSelected,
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
                #more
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
        @let view = visible();
        @let current = account();
        @if (view && current) {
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
          @if (nothingChosen()) {
            <ft-nothing-selected (choose)="chooseSections()" />
          }
          @if (view.balance) {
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
          }
          @if (view.details) {
            <section>
              <pn-section-header [title]="t('account.details')" />
              <pn-list>
                <pn-list-row [icon]="icons[current.type]" [title]="t('account.field.type')">
                  <span pnValue>{{ t('account.type.' + current.type) }}</span>
                </pn-list-row>
                @if (bankOf(current); as bank) {
                  <pn-list-row class="ft-long-value-row" [title]="t('account.field.bank')">
                    <pn-avatar
                      pnIcon
                      shape="square"
                      [initials]="initials(bank)"
                      [src]="logos.logoOf(current.bankKey)"
                    />
                    <span pnValue class="ft-long-name">{{ bank }}</span>
                  </pn-list-row>
                }
              </pn-list>
            </section>
          }
          @let shown = parts();
          @if (shown && view.goals) {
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
          }
          @if (shown && view.recentBookings) {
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
  protected readonly link = inject(BookingLink);
  protected readonly format = inject(FormatService);
  protected readonly online = inject(Connectivity).online;
  private readonly households = inject(HouseholdsService);
  private readonly views = readPageViews();
  private readonly view = inject(ViewActions);
  private readonly more = viewChild('more', { read: ElementRef<HTMLElement> });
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
  /** Which sections the user switched on (B23); `null` until that and the account are known. */
  protected readonly visible = computed(() => {
    const account = this.account();
    return account && this.views.of(account.householdId, 'account');
  });
  /** The sections “View” offers: those of the goals only to a member who can see them. */
  private readonly offered = computed<readonly AccountSection[]>(() => {
    const goals = this.parts() !== null || this.households.can('goals.read');
    return ACCOUNT_SECTIONS.filter((s) => goals || (s !== 'goals' && s !== 'recentBookings'));
  });
  protected readonly nothingChosen = computed(() => {
    const visible = this.visible();
    return visible !== null && this.offered().every((section) => !visible[section]);
  });
  /** Actions without permission are missing (ADR 0011). */
  protected readonly mayChangeBalance = computed(() => {
    const account = this.account();
    return account !== null && this.accounts.can('balances.set', account);
  });
  /**
   * “More actions”. “View” (B23) is there for everybody, as it changes only what they see themselves,
   * once the household of the account is the active one. Layout (B24) follows with its sheet.
   */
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
    if (this.visible() && account.householdId === this.households.activeId()) {
      items.push({
        label: t('view.title'),
        icon: 'eye',
        onSelect: () => void this.chooseSections(),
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
  protected readonly skeleton = delayedLoading(
    computed(() => this.visible() === null && this.error() === null),
  );

  constructor() {
    // “Undo” after a delete on S05, which led back here.
    const restored = inject(BookingsService).restored;
    restored.pipe(takeUntilDestroyed()).subscribe(({ goals }) => {
      if (goals.some(({ accountId }) => accountId === this.account()?.id)) this.load();
    });
  }

  /** B23. */
  protected async chooseSections(): Promise<void> {
    const visible = this.visible();
    if (!visible) return;
    await this.view.open(
      {
        page: 'account',
        offered: this.offered(),
        visible: ACCOUNT_SECTIONS.filter((section) => visible[section]),
        update: () => this.views.load(),
      },
      this.more,
    );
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

  /** S18 when a notification led here, otherwise S06. */
  protected goToList(): void {
    void this.link.leave('/accounts');
  }
}
