import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import {
  type BookingType,
  HOME_SECTIONS,
  type HomeSection,
  type OverviewResponse,
} from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnAmount } from '@manni2805/pane/amount';
import { PnButton } from '@manni2805/pane/button';
import { PnCard } from '@manni2805/pane/card';
import { PnEmptyState } from '@manni2805/pane/empty-state';
import { PnIconButton } from '@manni2805/pane/icon-button';
import { PnIconGroup } from '@manni2805/pane/icon-group';
import { type PnMenuItem, PnMenu, PnMenuTrigger } from '@manni2805/pane/menu';
import { PnSectionHeader } from '@manni2805/pane/section-header';
import { PnSheet } from '@manni2805/pane/sheet';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { PnStat } from '@manni2805/pane/stat';
import { PnStatGroup } from '@manni2805/pane/stat-group';
import { PnTooltip } from '@manni2805/pane/tooltip';
import { BookingRows } from '../../building-blocks/booking-rows/booking-rows';
import { GoalList } from '../../building-blocks/goal/goal-list';
import { HouseholdSwitcher } from '../../building-blocks/household-switcher/household-switcher';
import { LoadProblem } from '../../building-blocks/load-problem/load-problem';
import { delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { OfflineBanner } from '../../building-blocks/offline-banner/offline-banner';
import { PageFocus, isFocusLost } from '../../building-blocks/page-focus/page-focus';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { AccountsService } from '../../core/accounts/accounts.service';
import { BookingsService } from '../../core/bookings/bookings.service';
import { FormatService } from '../../core/format/format.service';
import { GoalsService } from '../../core/goals/goals.service';
import { HouseholdsService } from '../../core/households/households.service';
import { Connectivity } from '../../core/network/connectivity';
import { readAgain } from '../../core/network/read-again';
import { OverviewService } from '../../core/overview/overview.service';
import { LanguageService } from '../../i18n/language.service';
import { AccountActions } from '../accounts/account-actions';
import { BookingLink } from '../bookings/booking-link';
import { BookingSheet } from '../bookings/booking-sheet';
import { GoalActions } from '../goals/goal-actions';
import type { GoalsPageState } from '../goals/goals-page';
import { HouseholdActions } from '../household/household-actions';
import { HouseholdFeedback } from '../household/household-feedback';
import { NotificationBell } from '../notifications/notification-bell';
import { DepositsSection } from './deposits-section';
import { RatesSection } from './rates-section';
import { SavedSection } from './saved-section';
import { ViewSheet, type ViewSheetData } from './view-sheet';

/** Whether the household shares nothing of what the overview shows with the user. */
const sharesNothing = ({ facts }: OverviewResponse): boolean =>
  Object.values(facts).every((fact) => fact === null);

/** Whether no section is there: each one is switched off, or on but not shared. */
const showsNothing = (overview: OverviewResponse): boolean =>
  [
    overview.balance,
    overview.saved,
    overview.goalsDue,
    overview.recentBookings,
    overview.depositsPerMonth,
    overview.savedOverTime,
    overview.ratesPerMonth,
  ].every((part) => part === null);

/**
 * S01 · Overview, the start page: the key figures, the goals coming due and the newest bookings of
 * the active household, all from one answer (`OverviewService`). A part the household does not share
 * with the user, or that the user switched off (B23), is `null` and its card or section is missing,
 * never shown as 0 (ADR 0011); a section without entries stays and says so.
 *
 * The page reads the overview when it opens, after a switch of the household and whenever the
 * rights in it change – also those that a refused request (403, 404) or the return of the app to the
 * foreground read again. “More actions” (S01m) offers deposit, withdraw (B03 without a goal), a new
 * savings goal (B01) and a new account (B09), each only with the right and when it can work: a booking
 * needs a goal and a connection, a withdrawal something saved, a goal an account. After each of them, and after “Undo”
 * of a deleted booking, the overview is read again. “View” (B23) chooses the sections; it is also the
 * way back when all of them are switched off. Layout (B24) does not exist yet.
 */
@Component({
  selector: 'ft-overview-page',
  imports: [
    BookingRows,
    BookingSheet,
    DepositsSection,
    GoalList,
    HouseholdSwitcher,
    LoadProblem,
    NotificationBell,
    OfflineBanner,
    PageHeader,
    PnAmount,
    PnButton,
    PnCard,
    PnEmptyState,
    PnIconButton,
    PnIconGroup,
    PnMenu,
    PnMenuTrigger,
    PnSectionHeader,
    PnSkeleton,
    PnStat,
    PnStatGroup,
    PnTooltip,
    RatesSection,
    SavedSection,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <ft-page-header large [title]="t('nav.overview')">
        <ft-household-switcher
          pnSubtitle
          [households]="households.households()"
          [activeId]="households.activeId() ?? ''"
          [offline]="!online()"
          (opened)="actions.loadList()"
          (choose)="actions.switchTo($event)"
          (create)="actions.create()"
        />
        <pn-icon-group pnTrailing [label]="t('nav.overview')">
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
              <pn-menu #menu [label]="t('nav.overview')" [items]="menuItems()" />
            </pn-tooltip>
          }
        </pn-icon-group>
      </ft-page-header>
      <div class="ft-page">
        @if (overview(); as shown) {
          @if (!online()) {
            <ft-offline-banner />
          } @else if (error(); as problem) {
            <ft-load-problem [error]="problem" (retry)="load()" />
          }
          @if (nothingShared()) {
            <pn-empty-state icon="eye-off" [title]="t('empty.nothingShared.title')">
              {{ t('empty.nothingShared.body') }}
            </pn-empty-state>
          } @else if (noAccounts()) {
            <pn-empty-state icon="wallet" [title]="t('empty.overview.title')">
              {{ t('empty.overview.body') }}
              @if (mayAddAccount()) {
                <button
                  pnButton
                  pnAction
                  variant="tinted"
                  type="button"
                  aria-haspopup="dialog"
                  (click)="addAccount()"
                >
                  {{ t('account.add') }}
                </button>
              }
            </pn-empty-state>
          } @else if (nothingChosen()) {
            <pn-empty-state icon="eye" [title]="t('empty.overviewView.title')">
              {{ t('empty.overviewView.body') }}
              <button
                pnButton
                pnAction
                variant="tinted"
                type="button"
                aria-haspopup="dialog"
                (click)="chooseSections()"
              >
                {{ t('overview.view.title') }}
              </button>
            </pn-empty-state>
          } @else {
            @if (shown.balance || shown.saved) {
              <section>
                <pn-section-header [title]="t('overview.keyFigures')" />
                <div class="ft-stack">
                  @if (shown.balance; as balance) {
                    <pn-card class="ft-total">
                      <p class="t-subhead ft-muted">{{ t('overview.totalBalance') }}</p>
                      <pn-amount class="t-numeral" [value]="format.money(balance.totalCents)" />
                      @if (balance.oldestUpdatedAt; as oldest) {
                        <p class="t-footnote ft-muted">
                          {{ t('account.oldestBalance', { date: format.date(oldest) }) }}
                        </p>
                      }
                    </pn-card>
                  }
                  @if (shown.saved && shown.paidIn) {
                    <pn-stat-group>
                      <pn-stat
                        [label]="t('goal.saved')"
                        [hint]="t('overview.inGoals', { n: shown.saved.goalCount })"
                      >
                        <span pnValue>{{ format.money(shown.saved.totalCents) }}</span>
                      </pn-stat>
                      <pn-stat
                        [label]="t('overview.paidIn')"
                        [hint]="
                          t('overview.since', { date: format.date(shown.paidIn.month + '-01') })
                        "
                      >
                        <span pnValue>{{ format.money(shown.paidIn.totalCents) }}</span>
                      </pn-stat>
                    </pn-stat-group>
                  }
                </div>
              </section>
            }
            @if (shown.goalsDue; as due) {
              <section>
                <pn-section-header
                  [title]="t('overview.goalsDue')"
                  [showAll]="due.length > 0 ? t('goal.several') : undefined"
                  (showAllClick)="go('/goals')"
                />
                @if (due.length > 0) {
                  <ft-goal-list [goals]="due" (open)="openGoal($event)" />
                } @else {
                  <p class="t-body ft-section-hint">{{ t('overview.noData') }}</p>
                }
              </section>
            }
            @if (shown.recentBookings; as recent) {
              <section>
                <pn-section-header
                  [title]="t('account.recent')"
                  [showAll]="recent.length > 0 ? t('transaction.several') : undefined"
                  (showAllClick)="link.openList()"
                />
                @if (recent.length > 0) {
                  <ft-booking-rows
                    [bookings]="recent"
                    [goalNames]="goalNames()"
                    (open)="link.open($event)"
                  />
                } @else {
                  <p class="t-body ft-section-hint">{{ t('overview.noData') }}</p>
                }
              </section>
            }
            @if (shown.depositsPerMonth; as months) {
              <ft-deposits-section [months]="months" />
            }
            @if (shown.savedOverTime; as months) {
              <ft-saved-section [months]="months" />
            }
            @if (shown.ratesPerMonth; as rates) {
              <ft-rates-section [rates]="rates" (open)="openGoal($event)" />
            }
          }
        } @else if (problem(); as problem) {
          <ft-load-problem noBack [error]="problem" (retry)="load()" />
        } @else {
          <div [attr.aria-busy]="true">
            @if (skeleton()) {
              <pn-skeleton variant="block" height="160" />
            }
          </div>
        }
      </div>
      <ft-booking-sheet (booked)="load()" (outdated)="load()" />
    </ng-container>
  `,
})
export class OverviewPage {
  private readonly service = inject(OverviewService);
  protected readonly households = inject(HouseholdsService);
  protected readonly actions = inject(HouseholdActions);
  protected readonly format = inject(FormatService);
  protected readonly link = inject(BookingLink);
  protected readonly online = inject(Connectivity).online;
  private readonly feedback = inject(HouseholdFeedback);
  private readonly goals = inject(GoalsService);
  private readonly accounts = inject(AccountsService);
  private readonly goalActions = inject(GoalActions);
  private readonly accountActions = inject(AccountActions);
  private readonly transloco = inject(TranslocoService);
  private readonly language = inject(LanguageService);
  private readonly focus = inject(PageFocus);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly rows = viewChild(BookingRows);
  private readonly bookingSheet = viewChild(BookingSheet);
  private readonly more = viewChild('more', { read: ElementRef<HTMLElement> });
  private readonly sheet = inject(PnSheet);

  protected readonly overview = this.service.overview;
  protected readonly error = this.service.error;
  /** Why there is nothing to show; a 404 is no reason, as the households are read again. */
  protected readonly problem = computed(() => {
    const error = this.error();
    return error?.status === 404 ? null : error;
  });
  protected readonly skeleton = delayedLoading(
    computed(() => this.overview() === null && this.problem() === null),
  );
  protected readonly nothingShared = computed(() => {
    const overview = this.overview();
    return overview !== null && sharesNothing(overview);
  });
  /** Something is shared, but the user switched all of it off (B23). */
  protected readonly nothingChosen = computed(() => {
    const overview = this.overview();
    return overview !== null && showsNothing(overview);
  });
  /** The household has no accounts yet, as far as the user can see them. */
  protected readonly noAccounts = computed(() => this.overview()?.facts.accountCount === 0);
  protected readonly goalNames = computed(
    () =>
      new Map(this.overview()?.recentBookings?.map(({ goalId, goalName }) => [goalId, goalName])),
  );
  /** Who may add accounts sees them (ADR 0011). */
  protected readonly mayAddAccount = computed(
    () => this.overview()?.facts.accountCount != null && this.accounts.can('accounts.create'),
  );
  /**
   * S01m: only what the user may do and what can work; empty without the overview and beside the
   * welcome or “nothing shared”, which say themselves what there is to do. It asks the `facts`: the
   * key figures are missing when the user switched them off.
   */
  protected readonly menuItems = computed<PnMenuItem[]>(() => {
    this.language.lang();
    const overview = this.overview();
    if (!overview || this.nothingShared() || this.noAccounts()) return [];
    const t = (key: string) => this.transloco.translate<string>(key);
    const { accountCount, goalCount, hasSavings } = overview.facts;
    // Offline a booking cannot be sent, as on S03; the offline banner of the page says why.
    const offline = !this.online();
    const mayBook = goalCount !== null && goalCount > 0 && this.households.can('goals.write');
    const items: PnMenuItem[] = [];
    if (mayBook) {
      items.push({
        label: t('transaction.doDeposit'),
        icon: 'arrow-down-left',
        disabled: offline,
        onSelect: () => this.book('in'),
      });
    }
    if (mayBook && hasSavings) {
      items.push({
        label: t('transaction.doWithdraw'),
        icon: 'arrow-up-right',
        disabled: offline,
        onSelect: () => this.book('out'),
      });
    }
    if (accountCount !== null && this.goals.mayCreate()) {
      items.push({ label: t('goal.create'), icon: 'target', onSelect: () => void this.addGoal() });
    }
    if (this.mayAddAccount()) {
      items.push({
        label: t('account.add'),
        icon: 'wallet',
        onSelect: () => void this.addAccount(),
      });
    }
    items.push({
      label: t('overview.view.title'),
      icon: 'eye',
      onSelect: () => void this.chooseSections(),
    });
    return items;
  });
  /** The rights in the active household, as a text: only a change of them counts. */
  private readonly rights = computed(() => JSON.stringify(this.households.membership()));
  /** The page has shown an answer, so a later one may take the focus from what is gone. */
  private shown = false;

  constructor() {
    readAgain(() => void this.load());
    effect(() => {
      this.rights();
      if (this.households.activeId()) untracked(() => this.load());
    });
    // “Undo” after a delete on S05, which led back here.
    inject(BookingsService)
      .restored.pipe(takeUntilDestroyed())
      .subscribe(({ booking }) => {
        if (booking.householdId === this.households.activeId()) void this.load();
      });
  }

  protected async load(): Promise<void> {
    const error = await this.service.load();
    if (error?.status === 404) {
      await this.feedback.gone();
      return;
    }
    if (!this.overview()) return;
    if (this.shown) this.keepFocus();
    else this.placeFocus();
    this.shown = true;
  }

  /** Before the answer is rendered: what had the focus may be gone with it. */
  private keepFocus(): void {
    const active = this.document.activeElement;
    if (isFocusLost(this.document) || this.host.contains(active)) this.focus.keep();
  }

  /** After Back from S05 the booking that was opened gets the focus again, where it was. */
  private placeFocus(): void {
    const opened = this.link.takeOpened();
    if (!opened) return;
    afterNextRender(
      () => {
        this.document.defaultView?.scrollTo({ top: opened.scrollY, behavior: 'instant' });
        if (!isFocusLost(this.document)) return;
        if (!this.rows()?.focus(opened.id)) this.focus.keep();
      },
      { injector: this.injector },
    );
  }

  /** B03 without a goal: the user chooses it in the sheet. */
  private book(type: BookingType): void {
    this.bookingSheet()?.start(type);
  }

  /** B01; whatever came of it (also an account B09 made first), the overview is read again. */
  private async addGoal(): Promise<void> {
    await this.goalActions.add();
    await this.load();
  }

  /** B09. */
  protected async addAccount(): Promise<void> {
    const result = await this.accountActions.add();
    if (result !== undefined) await this.load();
  }

  /** B23; the sheet has read the overview again when it closes with a change. */
  protected async chooseSections(): Promise<void> {
    const household = this.households.active();
    const overview = this.overview();
    if (!household || !overview) return;
    const t = (key: string) => this.transloco.translate<string>(key);
    const data: ViewSheetData = {
      householdId: household.id,
      householdName: household.name ?? t('household.privateName'),
      offered: this.sharedSections(overview),
      visible: overview.sections ?? [],
    };
    const { closed } = this.sheet.open<true>(ViewSheet, data, { title: t('overview.view.title') });
    if (await closed) this.focusMore();
  }

  /** The sections that the household shares with the user, whether they are switched on or not. */
  private sharedSections({ facts }: OverviewResponse): HomeSection[] {
    const goals = facts.goalCount !== null;
    return HOME_SECTIONS.filter((section) => {
      if (section === 'keyFigures') return goals || facts.accountCount !== null;
      return goals && (section !== 'ratesPerMonth' || this.households.can('rates.read'));
    });
  }

  /** The sheet gives the focus back to what opened it, unless that went with the change. */
  private focusMore(): void {
    afterNextRender(
      () => {
        if (isFocusLost(this.document)) this.more()?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }

  /** S03; its Back leads here again. */
  protected openGoal(id: string): void {
    const state: GoalsPageState = { goalsUrl: this.router.url };
    void this.router.navigateByUrl(`/goals/${id}`, { state });
  }

  protected go(url: string): void {
    void this.router.navigateByUrl(url);
  }
}
