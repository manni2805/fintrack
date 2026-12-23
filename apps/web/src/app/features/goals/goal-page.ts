import { DOCUMENT, Location } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  type Signal,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import {
  type BookingInfo,
  type BookingType,
  type BookingWriteResponse,
  type GoalCycleInfo,
  type GoalInfo,
  type RateInfo,
  type RateWriteResponse,
  goalProgress,
} from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnButton } from '@manni2805/pane/button';
import { PnIconButton } from '@manni2805/pane/icon-button';
import { PnIconGroup } from '@manni2805/pane/icon-group';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { type PnMenuItem, PnMenu, PnMenuTrigger } from '@manni2805/pane/menu';
import { PnSectionHeader } from '@manni2805/pane/section-header';
import { PnSheetComponent } from '@manni2805/pane/sheet';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { PnTooltip } from '@manni2805/pane/tooltip';
import { BookingRows } from '../../building-blocks/booking-rows/booking-rows';
import { GoalHeaderCard } from '../../building-blocks/goal/goal-header-card';
import { LoadProblem } from '../../building-blocks/load-problem/load-problem';
import { delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { OfflineBanner } from '../../building-blocks/offline-banner/offline-banner';
import { isFocusLost } from '../../building-blocks/page-focus/page-focus';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { AccountsService } from '../../core/accounts/accounts.service';
import { BookingsService, newestBookings } from '../../core/bookings/bookings.service';
import { FormatService } from '../../core/format/format.service';
import { HouseholdDay } from '../../core/households/household-day';
import { GoalsService } from '../../core/goals/goals.service';
import { HouseholdRecordPage } from '../../core/households/household-record';
import { Connectivity } from '../../core/network/connectivity';
import { RatesService, withRate } from '../../core/rates/rates.service';
import { LanguageService } from '../../i18n/language.service';
import { accountBank } from '../accounts/account-view';
import { BookingLink } from '../bookings/booking-link';
import { BookingSheet } from '../bookings/booking-sheet';
import { NotificationBell } from '../notifications/notification-bell';
import { RateRows } from '../rates/rate-rows';
import { RateSheet } from '../rates/rate-sheet';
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
 * S03 · Savings goal: the progress, details, savings rates and last bookings of one goal, and
 * depositing and withdrawing (B04) and the savings rates (B06, B07). A goal the user cannot see does
 * not exist (404, ADR 0011).
 */
@Component({
  selector: 'ft-goal-page',
  imports: [
    BookingRows,
    BookingSheet,
    GoalHeaderCard,
    LoadProblem,
    NotificationBell,
    OfflineBanner,
    PageHeader,
    PnButton,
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
    RateRows,
    RateSheet,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <ft-page-header [title]="goal()?.name ?? t('nav.goals')" (navigate)="goToList()">
        <pn-icon-group pnTrailing [label]="t('filter.goal')">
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
              <pn-menu #menu [label]="goal()?.name ?? t('nav.goals')" [items]="menuItems()" />
            </pn-tooltip>
          }
        </pn-icon-group>
      </ft-page-header>
      <div class="ft-page">
        @if (goal(); as current) {
          @if (!online()) {
            <ft-offline-banner />
          }
          @let repeats = current.repeatRule.type !== 'none';
          <div class="ft-stack">
            <ft-goal-header-card [goal]="current" [cycle]="repeats ? current.cycleNo : null" />
            @if (mayChange()) {
              <div class="ft-goal-actions">
                <button
                  #deposit
                  pnButton
                  type="button"
                  variant="filled"
                  size="lg"
                  block
                  aria-haspopup="dialog"
                  [disabled]="!online()"
                  (click)="book('in')"
                >
                  {{ t('transaction.doDeposit') }}
                </button>
                <button
                  pnButton
                  type="button"
                  variant="tinted"
                  size="lg"
                  block
                  aria-haspopup="dialog"
                  [disabled]="!online() || current.savedCents === 0"
                  (click)="book('out')"
                >
                  {{ t('transaction.doWithdraw') }}
                </button>
              </div>
            }
          </div>
          <section>
            <pn-section-header [title]="t('goal.details')" />
            <pn-list>
              @if (current.dueDate; as due) {
                <pn-list-row
                  [title]="t('goal.field.due')"
                  [subtitle]="format.due(due, day.today())"
                >
                  <span pnValue>{{ format.date(due) }}</span>
                </pn-list-row>
              } @else {
                <pn-list-row [title]="t('goal.field.due')">
                  <span pnValue>{{ t('goal.noTargetDate') }}</span>
                </pn-list-row>
              }
              <pn-list-row
                [class.ft-long-value-row]="!repeats"
                [title]="t('goal.field.rhythm')"
                [subtitle]="repeats ? t('goal.restarts') : undefined"
              >
                <span pnValue>{{ format.rhythm(current.repeatRule) }}</span>
              </pn-list-row>
              @if (current.accountId; as accountId) {
                <pn-list-row
                  chevron
                  class="ft-row-sub-wrap"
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
            @if (shown.rates.length || mayChangeRates()) {
              <section>
                <pn-section-header [title]="t('goal.rates')">
                  @if (mayChangeRates()) {
                    <button
                      #addRate
                      pnButton
                      pnAction
                      type="button"
                      variant="tinted"
                      size="sm"
                      aria-haspopup="dialog"
                      [disabled]="!online()"
                      (click)="rateSheet()?.add()"
                    >
                      {{ t('rate.add') }}
                    </button>
                  }
                </pn-section-header>
                <ft-rate-rows
                  [rates]="shown.rates"
                  [goalReached]="reached()"
                  [editable]="mayChangeRates()"
                  (open)="rateSheet()?.edit($event)"
                />
              </section>
            }
            <section>
              <pn-section-header
                [title]="t('goal.transactions')"
                [showAll]="
                  shown.bookings.length || shown.cycles.length
                    ? t('transaction.several')
                    : undefined
                "
                (showAllClick)="link.openGoalList(current.id)"
              />
              <ft-booking-rows
                [bookings]="shown.bookings"
                [footer]="shown.bookings.length ? undefined : t('empty.transactions.title')"
                (open)="link.open($event)"
              />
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
      @if (goal(); as current) {
        <ft-booking-sheet [goal]="current" (booked)="onBooked($event)" (outdated)="load()" />
        <ft-rate-sheet
          [goal]="current"
          (saved)="onRateSaved($event)"
          (outdated)="readRatesAgain()"
        />
      }
    </ng-container>
  `,
})
export class GoalPage {
  private readonly goals = inject(GoalsService);
  private readonly bookings = inject(BookingsService);
  private readonly rates = inject(RatesService);
  private readonly actions = inject(GoalActions);
  private readonly accounts = inject(AccountsService);
  private readonly transloco = inject(TranslocoService);
  private readonly language = inject(LanguageService);
  private readonly router = inject(Router);
  protected readonly link = inject(BookingLink);
  protected readonly format = inject(FormatService);
  protected readonly day = inject(HouseholdDay);
  protected readonly online = inject(Connectivity).online;
  private readonly location = inject(Location);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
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
  protected readonly reached = computed(() => {
    const goal = this.goal();
    return goal !== null && goalProgress(goal).reached;
  });
  private readonly bookingSheet = viewChild(BookingSheet);
  protected readonly rateSheet = viewChild(RateSheet);
  private readonly deposit = viewChild('deposit', { read: ElementRef<HTMLElement> });
  private readonly addRate = viewChild('addRate', { read: ElementRef<HTMLElement> });
  /** ADR 0011: `goals.write` in the household of the goal. */
  protected readonly mayChange = computed(() => {
    const goal = this.goal();
    return goal !== null && this.goals.mayChange(goal);
  });
  /** ADR 0011: `rates.write`. */
  protected readonly mayChangeRates = computed(() => {
    const goal = this.goal();
    return goal !== null && this.rates.mayChange(goal);
  });
  /** "More actions"; empty without the right to change the goal. */
  protected readonly menuItems = computed<PnMenuItem[]>(() => {
    this.language.lang();
    if (!this.mayChange()) return [];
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

  constructor() {
    // “Undo” after a delete on S05, which led back here.
    this.bookings.restored.pipe(takeUntilDestroyed()).subscribe(({ goals }) => {
      if (goals.some(({ id }) => id === this.goal()?.id)) this.load();
    });
  }

  protected book(type: BookingType): void {
    this.bookingSheet()?.start(type);
  }

  /** Shows what the booking did; one for another goal changes nothing here. */
  protected onBooked({ booking, goals }: BookingWriteResponse): void {
    const before = this.goal();
    const now = goals.find(({ id }) => id === before?.id);
    if (!before || !now) return;
    this.page.record.set(now);
    this.page.parts.update(
      (parts) => parts && { ...parts, bookings: newestBookings(parts.bookings, booking, now) },
    );
    // A new cycle adds to the previous ones, and rates can end with the goal.
    const changesMore =
      now.cycleNo !== before.cycleNo || goalProgress(now).reached !== goalProgress(before).reached;
    if (changesMore || this.page.isReading()) this.load();
    // “Withdraw” opened the sheet and is now disabled, so the focus cannot return to it.
    if (now.savedCents === 0) this.keepFocus(this.deposit);
  }

  /** Shows what a savings rate did; its deposits are not in the answer, so they are read. */
  protected onRateSaved({ rate, goals, events }: RateWriteResponse): void {
    const now = goals.find(({ id }) => id === this.goal()?.id);
    if (!now) return;
    const before = this.parts()?.rates.find(({ id }) => id === rate.id);
    this.page.record.set(now);
    this.page.parts.update((parts) => parts && { ...parts, rates: withRate(parts.rates, rate) });
    const booked = rate.executedCount !== (before?.executedCount ?? 0);
    if (booked || this.page.isReading()) this.load();
    if (events.some(({ type }) => type === 'goalReached')) this.bookingSheet()?.congratulate(now);
    if (rate.status === 'ended') this.keepFocus(this.addRate);
  }

  /** After a try that failed, e.g. because the rate has ended meanwhile. */
  protected async readRatesAgain(): Promise<void> {
    await this.page.load();
    this.keepFocus(this.addRate);
  }

  /** Focuses `button` if the control that opened the sheet is gone, as the row of an ended rate. */
  private keepFocus(button: Signal<ElementRef<HTMLElement> | undefined>): void {
    afterNextRender(
      () => {
        if (isFocusLost(this.document)) button()?.nativeElement.focus({ preventScroll: true });
      },
      { injector: this.injector },
    );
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

  /** S18 when a notification led here; otherwise S02 as the user left it, or its active goals. */
  protected goToList(): void {
    const { goalsUrl } = (this.location.getState() ?? {}) as GoalsPageState;
    void this.link.leave(goalsUrl ?? '/goals');
  }
}
