import { Location } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import type { BookingInfo, GoalCycleInfo, GoalInfo, RateInfo } from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnBadge } from '@manni2805/pane/badge';
import { PnBanner } from '@manni2805/pane/banner';
import { PnIconButton } from '@manni2805/pane/icon-button';
import { PnIconGroup } from '@manni2805/pane/icon-group';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { type PnMenuItem, PnMenu, PnMenuTrigger } from '@manni2805/pane/menu';
import { PnSectionHeader } from '@manni2805/pane/section-header';
import { PnSheetComponent } from '@manni2805/pane/sheet';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { PnTooltip } from '@manni2805/pane/tooltip';
import { GoalHeaderCard } from '../../building-blocks/goal/goal-header-card';
import { LoadProblem } from '../../building-blocks/load-problem/load-problem';
import { delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { AccountsService } from '../../core/accounts/accounts.service';
import { FormatService } from '../../core/format/format.service';
import { GoalsService } from '../../core/goals/goals.service';
import { HouseholdRecordPage } from '../../core/households/household-record';
import { Connectivity } from '../../core/network/connectivity';
import { LanguageService } from '../../i18n/language.service';
import { accountBank } from '../accounts/account-view';
import { GoalActions } from './goal-actions';
import type { GoalsPageState } from './goals-page';

/** What S03 shows besides the goal itself. */
interface GoalParts {
  /** The completed cycles, newest first. */
  cycles: GoalCycleInfo[];
  /** Empty also for a member who cannot see the savings rates. */
  rates: RateInfo[];
  /** The last bookings of the current cycle. */
  bookings: BookingInfo[];
}

/**
 * S03 · Savings goal: the progress, details, savings rates and last bookings of one goal. A goal
 * the user cannot see does not exist (404, ADR 0011). Rates and bookings are read-only until their
 * sheets exist (B04, B06, B07, S04, S05).
 */
@Component({
  selector: 'ft-goal-page',
  imports: [
    GoalHeaderCard,
    LoadProblem,
    PageHeader,
    PnBadge,
    PnBanner,
    PnIconButton,
    PnIconGroup,
    PnList,
    PnListRow,
    PnMenu,
    PnMenuTrigger,
    PnSectionHeader,
    PnSheetComponent,
    PnSkeleton,
    PnTooltip,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <ft-page-header [title]="goal()?.name ?? t('nav.goals')" (navigate)="goToList()">
        @if (menuItems().length > 0) {
          <pn-icon-group pnTrailing [label]="t('common.moreActions')">
            <pn-tooltip side="start" [label]="t('common.moreActions')">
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
      <pn-menu #menu [label]="goal()?.name ?? t('nav.goals')" [items]="menuItems()" />
      <div class="ft-page">
        @if (goal(); as current) {
          @if (!online()) {
            <pn-banner tone="warning" [title]="t('offline.title')">
              {{ t('offline.sheetHint') }}
            </pn-banner>
          }
          @let repeats = current.repeatRule.type !== 'none';
          <ft-goal-header-card [goal]="current" [cycle]="repeats ? current.cycleNo : null" />
          <section>
            <pn-section-header [title]="t('goal.details')" />
            <pn-list>
              @if (current.dueDate; as due) {
                <pn-list-row [title]="t('goal.field.due')" [subtitle]="format.due(due)">
                  <span pnValue>{{ format.date(due) }}</span>
                </pn-list-row>
              } @else {
                <pn-list-row [title]="t('goal.field.due')">
                  <span pnValue>{{ t('goal.noTargetDate') }}</span>
                </pn-list-row>
              }
              <pn-list-row
                [title]="t('goal.field.rhythm')"
                [subtitle]="repeats ? t('goal.restarts') : undefined"
              >
                <span pnValue>{{ format.rhythm(current.repeatRule) }}</span>
              </pn-list-row>
              @if (current.accountId; as accountId) {
                <pn-list-row
                  chevron
                  [title]="t('goal.field.account')"
                  (click)="go('/accounts/' + accountId)"
                >
                  <span pnSubtitle class="ft-long-name">{{ accountText() }}</span>
                </pn-list-row>
              }
              @if (parts()?.cycles; as cycles) {
                @if (cycles[0]; as last) {
                  <pn-list-row
                    chevron
                    [title]="t('goal.cycles')"
                    [subtitle]="t('goal.lastPaidOut', { amount: format.money(last.paidOutCents) })"
                    (click)="cyclesOpen.set(true)"
                  >
                    <span pnValue>{{ cycles.length }}</span>
                  </pn-list-row>
                }
              }
            </pn-list>
          </section>
          @if (parts(); as shown) {
            @if (shown.rates.length) {
              <section>
                <pn-section-header [title]="t('goal.rates')" />
                <pn-list>
                  @for (rate of shown.rates; track rate.id) {
                    <pn-list-row [title]="format.rate(rate)">
                      <span pnSubtitle>
                        @if (rate.nextDate; as next) {
                          <span class="ft-line">{{ rateDates(rate, next) }}</span>&ngsp;
                        }
                        <span class="ft-line">{{
                          t('rate.booked', {
                            amount: format.money(rate.bookedCents),
                            n: rate.executedCount,
                          })
                        }}</span>
                      </span>
                      @if (rate.status === 'ended') {
                        <pn-badge pnValue tone="neutral">{{ t('rate.ended') }}</pn-badge>
                      }
                    </pn-list-row>
                  }
                </pn-list>
              </section>
            }
            <section>
              <pn-section-header [title]="t('goal.transactions')" />
              <pn-list [footer]="shown.bookings.length ? undefined : t('empty.transactions.title')">
                @for (booking of shown.bookings; track booking.id) {
                  @let type =
                    t(booking.type === 'in' ? 'transaction.deposit' : 'transaction.withdrawal');
                  @let date = format.relativeDay(booking.bookingDate);
                  <pn-list-row
                    [icon]="booking.type === 'in' ? 'arrow-down-left' : 'arrow-up-right'"
                    [title]="booking.source === 'rate' ? t('rate.name') : type"
                    [subtitle]="
                      booking.source === 'rate' ? t('transaction.line', { date, type }) : date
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
              <pn-skeleton variant="block" height="240" />
            }
          </div>
        }
        @if (error(); as problem) {
          <ft-load-problem [error]="problem" (retry)="load()" (back)="goToList()" />
        }
      </div>
      <pn-sheet [title]="t('goal.cycles')" [open]="cyclesOpen()" (closed)="cyclesOpen.set(false)">
        <pn-list>
          @for (cycle of parts()?.cycles; track cycle.cycleNo) {
            <pn-list-row
              [title]="t('goal.cycle', { n: cycle.cycleNo })"
              [subtitle]="
                t('goal.cycleLine', { date: format.date(cycle.endedOn), n: cycle.bookingCount })
              "
            >
              <span pnValue>{{ format.money(cycle.paidOutCents) }}</span>
            </pn-list-row>
          }
        </pn-list>
      </pn-sheet>
    </ng-container>
  `,
})
export class GoalPage {
  private readonly goals = inject(GoalsService);
  private readonly actions = inject(GoalActions);
  private readonly accounts = inject(AccountsService);
  private readonly transloco = inject(TranslocoService);
  private readonly language = inject(LanguageService);
  private readonly router = inject(Router);
  protected readonly format = inject(FormatService);
  protected readonly online = inject(Connectivity).online;
  private readonly location = inject(Location);
  private readonly page = new HouseholdRecordPage<GoalInfo, GoalParts>({
    get: (id) => this.goals.get(id),
    parts: async (goal) => {
      const [cycles, rates, bookings] = await Promise.all([
        this.goals.cycles(goal),
        this.goals.rates(goal),
        this.goals.recentBookings(goal),
      ]);
      return { cycles, rates, bookings };
    },
    listUrl: '/goals',
  });

  protected readonly goal = this.page.record;
  protected readonly parts = this.page.parts;
  protected readonly error = this.page.error;
  protected readonly skeleton = delayedLoading(this.page.loading);
  protected readonly cyclesOpen = signal(false);
  /** "More actions"; empty without the right to change the goal (ADR 0011). */
  protected readonly menuItems = computed<PnMenuItem[]>(() => {
    this.language.lang();
    const goal = this.goal();
    if (!goal || !this.goals.mayChange(goal)) return [];
    const t = (key: string) => this.transloco.translate<string>(key);
    return [
      { label: t('goal.edit'), icon: 'edit', onSelect: () => void this.edit() },
      {
        label: t('goal.delete.action'),
        icon: 'trash',
        destructive: true,
        onSelect: () => void this.remove(),
      },
    ];
  });
  /** Name and bank of the account; nothing until the accounts are known. */
  protected readonly accountText = computed(() => {
    const account = this.accounts.list()?.find(({ id }) => id === this.goal()?.accountId);
    return account && [account.name, accountBank(account)].filter(Boolean).join(' · ');
  });

  /** “Next: 28 Dec · Until the goal”; short dates, so that it fits one line on a phone. */
  protected rateDates({ endRule }: RateInfo, nextDate: string): string {
    const next = this.transloco.translate<string>('rate.next', {
      date: this.format.date(nextDate, 'short'),
    });
    if (endRule.type === 'never') return next;
    const end = this.transloco.translate<string>(`rate.until.${endRule.type}`, {
      ...(endRule.type === 'date' && { date: this.format.date(endRule.date, 'short') }),
      ...(endRule.type === 'count' && { n: endRule.count }),
    });
    return `${next} · ${end}`;
  }

  private edit(): Promise<void> {
    return this.page.run((goal) => this.actions.edit(goal));
  }

  private async remove(): Promise<void> {
    const goal = this.goal();
    if (!goal) return;
    const result = await this.actions.remove(goal);
    if (!this.page.shows(goal)) return;
    if (result === 'deleted') this.goToList();
    else if (result === 'gone') await this.page.load();
  }

  protected load(): void {
    void this.page.load();
  }

  protected go(url: string): void {
    void this.router.navigateByUrl(url);
  }

  /** S02 as the user left it, with its segment; without one the active goals. */
  protected goToList(): void {
    const { goalsUrl } = (this.location.getState() ?? {}) as GoalsPageState;
    if (goalsUrl) this.go(goalsUrl);
    else this.page.goToList();
  }
}
