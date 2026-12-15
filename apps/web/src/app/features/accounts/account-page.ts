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
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import {
  type AccountInfo,
  BALANCE_CHECK_DAYS,
  type BookingInfo,
  type GoalInfo,
} from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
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
import { LoadProblem } from '../../building-blocks/load-problem/load-problem';
import { delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { AccountsService } from '../../core/accounts/accounts.service';
import { type ApiError, toApiError } from '../../core/api/api-error';
import { FormatService } from '../../core/format/format.service';
import { HouseholdsService } from '../../core/households/households.service';
import { Connectivity } from '../../core/network/connectivity';
import { LanguageService } from '../../i18n/language.service';
import { AccountActions, type AccountInUse, type AccountResult } from './account-actions';
import { accountBank } from './account-view';

/** What belongs to the savings goals of an account; `null` for a member who cannot see the goals. */
interface AccountGoals {
  goals: GoalInfo[];
  bookings: BookingInfo[];
}

/**
 * S07 · Account: the balance, details, savings goals and last bookings of one account. An account
 * the user cannot see does not exist (404, ADR 0011). The rows of goals and bookings open nothing
 * until S03 and S08 exist.
 *
 * The app shows one household at a time, so an account of another household (a link from elsewhere)
 * makes that household active first, and switching the household leaves the page.
 */
@Component({
  selector: 'ft-account-page',
  imports: [
    LoadProblem,
    PageHeader,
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
        @if (menuItems().length > 0) {
          <pn-icon-group pnTrailing [label]="t('common.moreActions')">
            <pn-tooltip [label]="t('common.moreActions')">
              <button
                pnIconButton
                icon="more"
                [label]="t('common.moreActions')"
                [pnMenuTrigger]="menu"
              ></button>
            </pn-tooltip>
          </pn-icon-group>
        }
      </ft-page-header>
      <pn-menu #menu [label]="account()?.name ?? t('nav.accounts')" [items]="menuItems()" />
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
            <pn-banner tone="warning" [title]="t('offline.title')">
              {{ t('offline.sheetHint') }}
            </pn-banner>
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
              <pn-list-row [title]="t('account.field.type')">
                <span pnValue>{{ t('account.type.' + current.type) }}</span>
              </pn-list-row>
              @if (bankOf(current); as bank) {
                <pn-list-row [title]="t('account.field.bank')">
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
                    [icon]="goal.icon"
                    [title]="goal.name"
                    [subtitle]="
                      t('goal.amountOfTarget', {
                        saved: format.money(goal.savedCents),
                        target: format.money(goal.targetCents),
                      })
                    "
                  />
                }
              </pn-list>
            </section>
            <section>
              <pn-section-header [title]="t('account.recent')" />
              <pn-list [footer]="shown.bookings.length ? undefined : t('empty.transactions.title')">
                @for (booking of shown.bookings; track booking.id) {
                  @let type =
                    t(booking.type === 'in' ? 'transaction.deposit' : 'transaction.withdrawal');
                  <pn-list-row
                    [icon]="booking.type === 'in' ? 'arrow-down-left' : 'arrow-up-right'"
                    [title]="goalNames().get(booking.goalId) ?? type"
                    [subtitle]="
                      t(booking.source === 'rate' ? 'transaction.lineRate' : 'transaction.line', {
                        date: format.date(booking.bookingDate),
                        type,
                      })
                    "
                  >
                    <span pnValue>{{ format.signedMoney(booking.amountCents, booking.type) }}</span>
                  </pn-list-row>
                }
              </pn-list>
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
  private readonly households = inject(HouseholdsService);
  private readonly transloco = inject(TranslocoService);
  private readonly language = inject(LanguageService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly format = inject(FormatService);
  protected readonly online = inject(Connectivity).online;
  private readonly params = toSignal(inject(ActivatedRoute).paramMap, { requireSync: true });
  private readonly id = computed(() => this.params().get('id') ?? '');

  protected readonly checkDays = BALANCE_CHECK_DAYS;
  protected readonly bankOf = accountBank;
  protected readonly account = signal<AccountInfo | null>(null);
  /** `null` until they are loaded, and for a member who cannot see the goals. */
  protected readonly parts = signal<AccountGoals | null>(null);
  protected readonly error = signal<ApiError | null>(null);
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
  protected readonly skeleton = delayedLoading(
    computed(() => this.account() === null && this.error() === null),
  );
  /** Ignores answers for an account that is no longer the one shown, or after leaving the page. */
  private loads = 0;
  private household = this.households.activeId();

  constructor() {
    this.destroyRef.onDestroy(() => this.loads++);
    effect(() => {
      this.id();
      untracked(() => {
        this.account.set(null);
        this.parts.set(null);
        void this.load();
      });
    });
    effect(() => {
      const active = this.households.activeId();
      if (!active || active === this.household) return;
      this.household = active;
      if (active !== untracked(this.account)?.householdId) this.goToList();
    });
  }

  protected async load(): Promise<void> {
    const load = ++this.loads;
    this.error.set(null);
    try {
      const account = await this.accounts.get(this.id());
      if (load !== this.loads) return;
      this.account.set(account);
      if (account.householdId !== this.households.activeId() && this.online()) {
        await this.households.switchTo(account.householdId);
      }
      const [goals, bookings] = await Promise.all([
        this.accounts.goals(account),
        this.accounts.recentBookings(account),
      ]);
      if (load === this.loads) this.parts.set(goals && bookings && { goals, bookings });
    } catch (thrown) {
      if (load !== this.loads) return;
      const error = toApiError(thrown);
      // Nothing of an account that has disappeared meanwhile stays on the page.
      if (error.status === 404) this.account.set(null);
      this.error.set(error);
    }
  }

  private async remove(): Promise<void> {
    const account = this.account();
    if (!account) return;
    const result = await this.actions.remove(account);
    if (!this.shows(account)) return;
    if (result === 'deleted') this.goToList();
    else if (result === 'gone') await this.load();
    else if (result) {
      this.inUse.set(result);
      this.inUseOpen.set(true);
    }
  }
  protected readonly closeInUse = (): void => this.inUseOpen.set(false);
  private edit(): Promise<void> {
    return this.run((account) => this.actions.edit(account));
  }
  protected readonly changeBalance = (): Promise<void> =>
    this.run((account) => this.actions.changeBalance(account));
  protected readonly ignore = (): Promise<void> =>
    this.run((account) => this.actions.ignoreCheck(account));

  /** Whether the page is still open and shows this account, after an action has ended. */
  private shows(account: AccountInfo): boolean {
    return !this.destroyRef.destroyed && this.id() === account.id;
  }

  /** Shows the account as the action left it. */
  private async run(action: (account: AccountInfo) => Promise<AccountResult>): Promise<void> {
    const account = this.account();
    if (!account) return;
    const result = await action(account);
    if (!this.shows(account)) return;
    if (result === 'gone') await this.load();
    else if (result) this.account.set(result);
  }

  protected goToList(): void {
    void this.router.navigateByUrl('/accounts');
  }
}
