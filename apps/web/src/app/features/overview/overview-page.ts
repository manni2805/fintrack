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
import { Router } from '@angular/router';
import type { OverviewResponse } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnAmount } from '@manni2805/pane/amount';
import { PnBanner } from '@manni2805/pane/banner';
import { PnCard } from '@manni2805/pane/card';
import { PnEmptyState } from '@manni2805/pane/empty-state';
import { PnSectionHeader } from '@manni2805/pane/section-header';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { PnStat } from '@manni2805/pane/stat';
import { PnStatGroup } from '@manni2805/pane/stat-group';
import { BookingRows } from '../../building-blocks/booking-rows/booking-rows';
import { GoalList } from '../../building-blocks/goal/goal-list';
import { HouseholdSwitcher } from '../../building-blocks/household-switcher/household-switcher';
import { LoadProblem } from '../../building-blocks/load-problem/load-problem';
import { delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { PageFocus, isFocusLost } from '../../building-blocks/page-focus/page-focus';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { FormatService } from '../../core/format/format.service';
import { HouseholdsService } from '../../core/households/households.service';
import { Connectivity } from '../../core/network/connectivity';
import { OverviewService } from '../../core/overview/overview.service';
import { BookingLink } from '../bookings/booking-link';
import type { GoalsPageState } from '../goals/goals-page';
import { HouseholdActions } from '../household/household-actions';
import { HouseholdFeedback } from '../household/household-feedback';

/** Whether the household shares nothing of what the overview shows with the user. */
const sharesNothing = (overview: OverviewResponse): boolean =>
  Object.values(overview).every((part) => part === null);

/**
 * S01 · Overview, the start page: the key figures, the goals coming due and the newest bookings of
 * the active household, all from one answer (`OverviewService`). A part the household does not share
 * with the user is `null` and its card or section is missing, never shown as 0 (ADR 0011); a section
 * without entries is left out.
 *
 * The page reads the overview when it opens, after a switch of the household and whenever the
 * rights in it change – also those that a refused request (403, 404) or the return of the app to the
 * foreground read again.
 */
@Component({
  selector: 'ft-overview-page',
  imports: [
    BookingRows,
    GoalList,
    HouseholdSwitcher,
    LoadProblem,
    PageHeader,
    PnAmount,
    PnBanner,
    PnCard,
    PnEmptyState,
    PnSectionHeader,
    PnSkeleton,
    PnStat,
    PnStatGroup,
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
      </ft-page-header>
      <div class="ft-page">
        @if (overview(); as shown) {
          @if (!online()) {
            <pn-banner tone="warning" [title]="t('offline.title')">
              {{ t('offline.sheetHint') }}
            </pn-banner>
          } @else if (error(); as problem) {
            <ft-load-problem [error]="problem" (retry)="load()" />
          }
          @if (nothingShared()) {
            <pn-empty-state icon="eye-off" [title]="t('empty.nothingShared.title')">
              {{ t('empty.nothingShared.body') }}
            </pn-empty-state>
          } @else if (shown.balance?.accountCount === 0) {
            <pn-empty-state icon="wallet" [title]="t('empty.overview.title')">
              {{ t('empty.overview.body') }}
            </pn-empty-state>
          } @else {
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
            @if (shown.goalsDue?.length) {
              <section>
                <pn-section-header
                  [title]="t('overview.goalsDue')"
                  [showAll]="t('goal.several')"
                  (showAllClick)="go('/goals')"
                />
                <ft-goal-list [goals]="shown.goalsDue ?? []" (open)="openGoal($event)" />
              </section>
            }
            @if (shown.recentBookings?.length) {
              <section>
                <pn-section-header
                  [title]="t('account.recent')"
                  [showAll]="t('transaction.several')"
                  (showAllClick)="link.openList()"
                />
                <ft-booking-rows
                  [bookings]="shown.recentBookings ?? []"
                  [goalNames]="goalNames()"
                  (open)="link.open($event)"
                />
              </section>
            }
          }
        } @else if (problem(); as problem) {
          <ft-load-problem [error]="problem" (retry)="load()" />
        } @else {
          <div [attr.aria-busy]="true">
            @if (skeleton()) {
              <pn-skeleton variant="block" height="160" />
            }
          </div>
        }
      </div>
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
  private readonly focus = inject(PageFocus);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly rows = viewChild(BookingRows);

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
  protected readonly goalNames = computed(
    () =>
      new Map(this.overview()?.recentBookings?.map(({ goalId, goalName }) => [goalId, goalName])),
  );
  /** The rights in the active household, as a text: only a change of them counts. */
  private readonly rights = computed(() => JSON.stringify(this.households.membership()));
  /** The page has shown an answer, so a later one may take the focus from what is gone. */
  private shown = false;

  constructor() {
    effect(() => {
      this.rights();
      if (this.households.activeId()) untracked(() => this.load());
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

  /** S03; its Back leads here again. */
  protected openGoal(id: string): void {
    const state: GoalsPageState = { goalsUrl: this.router.url };
    void this.router.navigateByUrl(`/goals/${id}`, { state });
  }

  protected go(url: string): void {
    void this.router.navigateByUrl(url);
  }
}
