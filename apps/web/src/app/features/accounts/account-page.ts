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
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PnSectionHeader } from '@manni2805/pane/section-header';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { PnStat } from '@manni2805/pane/stat';
import { delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { AccountsService } from '../../core/accounts/accounts.service';
import { type ApiError, toApiError } from '../../core/api/api-error';
import { FormatService } from '../../core/format/format.service';
import { HouseholdsService } from '../../core/households/households.service';
import { Connectivity } from '../../core/network/connectivity';
import { accountBank } from './account-view';
import { LoadProblem } from './load-problem';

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
    PnList,
    PnListRow,
    PnSectionHeader,
    PnSkeleton,
    PnStat,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <ft-page-header [title]="account()?.name ?? t('nav.accounts')" (navigate)="goToList()" />
      <div class="ft-page">
        @if (account(); as current) {
          @if (!online()) {
            <pn-banner tone="warning" [title]="t('offline.title')">
              {{ t('offline.sheetHint') }}
            </pn-banner>
          }
          @if (accounts.needsCheck(current)) {
            <pn-banner tone="warning" [title]="t('account.checkBalance')">
              {{ t('account.checkBalanceText', { days: checkDays }) }}
            </pn-banner>
          }
          <pn-stat
            [label]="t('account.balance')"
            [hint]="
              t('account.lastChanged', { when: format.relativeDay(current.balanceUpdatedAt) })
            "
          >
            <span pnValue>{{ format.money(current.balanceCents) }}</span>
          </pn-stat>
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
  private readonly households = inject(HouseholdsService);
  private readonly router = inject(Router);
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
  protected readonly goalNames = computed(
    () => new Map(this.parts()?.goals.map(({ id, name }) => [id, name])),
  );
  protected readonly skeleton = delayedLoading(
    computed(() => this.account() === null && this.error() === null),
  );
  /** Ignores answers for an account that is no longer the one shown, or after leaving the page. */
  private loads = 0;
  private household = this.households.activeId();

  constructor() {
    inject(DestroyRef).onDestroy(() => this.loads++);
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
        this.accounts.goals(account.id),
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

  protected goToList(): void {
    void this.router.navigateByUrl('/accounts');
  }
}
