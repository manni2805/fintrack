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
  viewChildren,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import type { BookingType, GoalCycleInfo, GoalInfo } from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnIconGroup } from '@manni2805/pane/icon-group';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PnSectionHeader } from '@manni2805/pane/section-header';
import { PnSegmented } from '@manni2805/pane/segmented';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { LoadProblem } from '../../building-blocks/load-problem/load-problem';
import { delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { PageFocus } from '../../building-blocks/page-focus/page-focus';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { type BookingFilter, BookingsService } from '../../core/bookings/bookings.service';
import { FormatService } from '../../core/format/format.service';
import { GoalsService } from '../../core/goals/goals.service';
import { HouseholdRecordPage } from '../../core/households/household-record';
import { Connectivity } from '../../core/network/connectivity';
import { LanguageService } from '../../i18n/language.service';
import { NotificationBell } from '../notifications/notification-bell';
import { readCycle, readFilter } from './booking-filter';
import { BookingLink } from './booking-link';
import { BookingList } from './booking-list';
import { ExportButton } from './export-button';
import type { ExportSheetData } from './export-sheet';
import { typeOf, typeSegments } from './booking-type-filter';

let nextId = 0;

/**
 * S04 · Savings goal transactions. A goal that repeats, or has had several cycles, shows its current
 * cycle and below it the earlier ones, one row each with its number of bookings. Their entries are read
 * only when one is opened (`?cycle=2`), so fifty cycles are one request. Other goals have one list.
 */
@Component({
  selector: 'ft-goal-bookings-page',
  imports: [
    BookingList,
    ExportButton,
    LoadProblem,
    NotificationBell,
    PageHeader,
    PnBanner,
    PnIconGroup,
    PnList,
    PnListRow,
    PnSectionHeader,
    PnSegmented,
    PnSkeleton,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <ft-page-header
        [title]="cycle() === null ? t('transaction.title') : t('goal.cycle', { n: cycle() })"
        (navigate)="leave()"
      >
        <pn-icon-group pnTrailing [label]="t('transaction.title')">
          <ft-notification-bell />
          @if (exportData(); as data) {
            <ft-export-button [data]="data" [offlineHint]="offlineHint" />
          }
        </pn-icon-group>
      </ft-page-header>
      <div class="ft-page">
        @if (goal(); as current) {
          @if (!online()) {
            <pn-banner tone="warning" [title]="t('offline.title')">
              <span [id]="offlineHint">{{ t('offline.sheetHint') }}</span>
            </pn-banner>
          }
          <div class="ft-stack">
            <p class="ft-goal-name ft-muted ft-long-name">{{ current.name }}</p>
            @if (hasEntries()) {
              <pn-segmented
                [label]="t('transaction.type')"
                [options]="types()"
                [value]="type() ?? 'all'"
                (valueChange)="show(typeOf($event))"
              />
            }
          </div>
          @if (grouped() && cycle() === null) {
            <section>
              <pn-section-header [title]="t('goal.currentCycle', { n: current.cycleNo })" />
              <ft-booking-list
                preview
                [householdId]="current.householdId"
                [filter]="filter()"
                [narrowed]="type() !== null"
                (resetFilters)="show()"
                (showAll)="openCycle(current.cycleNo)"
                (missing)="load()"
                (back)="leave()"
              />
            </section>
            @if (cycles().length) {
              <section>
                <pn-section-header [title]="t('goal.cycles')" />
                <pn-list>
                  @for (past of cycles(); track past.cycleNo) {
                    <pn-list-row
                      #cycleRow
                      chevron
                      [title]="t('goal.cycle', { n: past.cycleNo })"
                      [subtitle]="
                        t(type() === null ? 'goal.cycleLine' : 'goal.cyclePaidOut', {
                          date: format.date(past.endedOn),
                          n: past.bookingCount,
                        })
                      "
                      (click)="openCycle(past.cycleNo)"
                    >
                      <span pnValue>{{ format.money(past.paidOutCents) }}</span>
                    </pn-list-row>
                  }
                </pn-list>
              </section>
            }
          } @else {
            <ft-booking-list
              [householdId]="current.householdId"
              [filter]="filter()"
              [narrowed]="type() !== null"
              (resetFilters)="show()"
              (missing)="load()"
              (back)="leave()"
            />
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
    </ng-container>
  `,
})
export class GoalBookingsPage {
  private readonly goals = inject(GoalsService);
  private readonly link = inject(BookingLink);
  private readonly route = inject(ActivatedRoute);
  private readonly transloco = inject(TranslocoService);
  private readonly language = inject(LanguageService);
  private readonly focus = inject(PageFocus);

  private readonly injector = inject(Injector);
  protected readonly format = inject(FormatService);
  protected readonly online = inject(Connectivity).online;
  private readonly query = toSignal(this.route.queryParamMap, { requireSync: true });
  private readonly list = viewChild(BookingList);
  private readonly cycleRows = viewChildren('cycleRow', { read: ElementRef<HTMLElement> });
  private readonly page = new HouseholdRecordPage<GoalInfo, GoalCycleInfo[]>({
    get: (id) => this.goals.get(id),
    parts: (goal) => this.goals.cycles(goal),
    listUrl: '/goals',
  });

  protected readonly goal = this.page.record;
  protected readonly error = this.page.error;
  protected readonly skeleton = delayedLoading(this.page.loading);
  /** The completed cycles, newest first. */
  protected readonly cycles = computed(() => this.page.parts() ?? []);
  protected readonly grouped = computed(() => {
    const goal = this.goal();
    return goal !== null && (goal.repeatRule.type !== 'none' || goal.cycleNo > 1);
  });
  /** The cycle in the address, if the goal has it; `null` for the overview. */
  protected readonly cycle = computed(() =>
    this.grouped() ? readCycle(this.query(), this.goal()?.cycleNo ?? 0) : null,
  );
  protected readonly type = computed(() => readFilter(this.query()).type ?? null);
  protected readonly filter = computed<BookingFilter>(() => {
    const goal = this.goal();
    const type = this.type();
    return {
      ...(goal && { goalId: [goal.id] }),
      ...(goal && this.grouped() && { cycleNo: this.cycle() ?? goal.cycleNo }),
      ...(type && { type }),
    };
  });
  /** Nothing to filter for a goal that has no bookings at all. */
  protected readonly hasEntries = computed(
    () => !this.list()?.nothing() || this.cycles().length > 0,
  );
  /**
   * B11 with the type of the page: the cycle that is open, or every booking of the goal on the page
   * with all its cycles. None for a goal that has no bookings at all.
   */
  protected readonly exportData = computed<ExportSheetData | null>(() => {
    const goal = this.goal();
    if (!goal || !this.hasEntries()) return null;
    const cycle = this.cycle();
    const type = this.type();
    const filter: BookingFilter = {
      goalId: [goal.id],
      ...(cycle !== null && { cycleNo: cycle }),
      ...(type && { type }),
    };
    return { householdId: goal.householdId, filter, goal: { name: goal.name, cycle } };
  });
  protected readonly offlineHint = `ft-goal-transactions-offline-${++nextId}`;
  protected readonly typeOf = typeOf;
  protected readonly types = computed(() => {
    this.language.lang();
    return typeSegments((key) => this.transloco.translate(key));
  });

  constructor() {
    let before: number | null | undefined;
    effect(() => {
      if (!this.goal()) return;
      const cycle = this.cycle();
      const left = before;
      before = cycle;
      if (left === undefined || left === cycle) return;
      untracked(() => this.placeFocus(cycle === null ? left : null));
    });
    // “Undo” after a delete on S05, which led back here; it can have reopened a cycle.
    inject(BookingsService)
      .restored.pipe(takeUntilDestroyed())
      .subscribe(({ goals }) => {
        if (goals.some(({ id }) => id === this.goal()?.id)) this.load();
      });
  }

  /** The row that opened a cycle is gone with the overview; on the way back it has the focus again. */
  private placeFocus(left: number | null): void {
    afterNextRender(
      () => {
        const index = this.cycles().findIndex(({ cycleNo }) => cycleNo === left);
        const row = this.cycleRows()[index]?.nativeElement.querySelector('button');
        if (row) row.focus();
        else this.focus.keep();
      },
      { injector: this.injector },
    );
  }

  protected openCycle(cycle: number): void {
    const goal = this.goal();
    if (goal) this.link.openGoalList(goal.id, this.params(cycle, this.type()));
  }

  /** Filters by type; without one all bookings. */
  protected show(type?: BookingType): void {
    this.link.changeQuery(this.route, this.params(this.cycle(), type ?? null));
  }

  private params(cycle: number | null, type: BookingType | null) {
    return { ...(cycle !== null && { cycle }), ...(type && { type }) };
  }

  protected load(): void {
    void this.page.load();
  }

  protected goToList(): void {
    this.page.goToList();
  }

  /** Where the user came from; after a direct visit from a cycle to all of them, then to the goal. */
  protected leave(): void {
    const id = this.goal()?.id;
    if (!id) this.goToList();
    else void this.link.leave(this.cycle() === null ? `/goals/${id}` : `/goals/${id}/transactions`);
  }
}
