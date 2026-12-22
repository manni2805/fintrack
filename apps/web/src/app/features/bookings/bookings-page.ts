import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import type { RateInfo } from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnIconGroup } from '@manni2805/pane/icon-group';
import { PnMultiSelect } from '@manni2805/pane/multi-select';
import { PnSegmented } from '@manni2805/pane/segmented';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { FilterBar } from '../../building-blocks/filter-bar/filter-bar';
import { LoadProblem } from '../../building-blocks/load-problem/load-problem';
import { delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { OfflineBanner } from '../../building-blocks/offline-banner/offline-banner';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { AccountsService } from '../../core/accounts/accounts.service';
import { type BookingFilter, BookingsService } from '../../core/bookings/bookings.service';
import { FormatService } from '../../core/format/format.service';
import { GoalsService } from '../../core/goals/goals.service';
import { HouseholdsService } from '../../core/households/households.service';
import { RatesService } from '../../core/rates/rates.service';
import { Connectivity } from '../../core/network/connectivity';
import { readAgain } from '../../core/network/read-again';
import { LanguageService } from '../../i18n/language.service';
import { NotificationBell } from '../notifications/notification-bell';
import {
  addressParams,
  chosenGoals,
  filterParams,
  fitFilter,
  goalsOn,
  ratesOf,
  readFilter,
} from './booking-filter';
import { BookingLink } from './booking-link';
import { BookingList } from './booking-list';
import type { ExportSheetData } from './export-sheet';
import { ExportButton } from './export-button';
import { typeOf, typeSegments } from './booking-type-filter';

let nextId = 0;

const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

/** The values as `pn-multi-select` takes them. */
const texts = (values: readonly (string | number)[] = []): string[] => values.map(String);
const options = (records: readonly { id: string; name: string }[]) =>
  records.map(({ id, name }) => ({ value: id, label: name }));

/**
 * S08 · All transactions: the bookings of the active household, with filters that live in the address
 * (`readFilter()`). What the address names is checked against the accounts, goals, savings rates and
 * years of the household before anything is asked for. A switch of the household drops the filters.
 */
@Component({
  selector: 'ft-bookings-page',
  imports: [
    BookingList,
    ExportButton,
    FilterBar,
    LoadProblem,
    NotificationBell,
    OfflineBanner,
    PageHeader,
    PnIconGroup,
    PnMultiSelect,
    PnSegmented,
    PnSkeleton,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <ft-page-header [title]="t('transaction.title')" (navigate)="leave()">
        <pn-icon-group pnTrailing [label]="t('transaction.title')">
          <ft-notification-bell />
          @if (exportData(); as data) {
            <ft-export-button [data]="data" [offlineHint]="offlineHint" />
          }
        </pn-icon-group>
      </ft-page-header>
      <div class="ft-page">
        @if (filter(); as current) {
          @if (!online() && list()?.known()) {
            <ft-offline-banner [hintId]="offlineHint" />
          }
          @if (!list()?.nothing()) {
            <div class="ft-stack">
              <ft-filter-bar
                [count]="hiddenFilters()"
                [expanded]="filtersOpen()"
                (expandedChange)="openFilters($event)"
              >
                <pn-multi-select
                  ftFilterMain
                  [label]="t('filter.year')"
                  [options]="yearOptions()"
                  [value]="texts(current.year)"
                  (valueChange)="change({ year: numbers($event) })"
                />
                <pn-multi-select
                  [label]="t('filter.month')"
                  [options]="monthOptions()"
                  [value]="texts(current.month)"
                  (valueChange)="change({ month: numbers($event) })"
                />
                @if (accountChoices(); as accounts) {
                  <pn-multi-select
                    [label]="t('filter.account')"
                    [options]="options(accounts)"
                    [value]="texts(current.accountId)"
                    (valueChange)="change({ accountId: $event })"
                  />
                }
                <pn-multi-select
                  [label]="t('filter.goal')"
                  [options]="options(goalChoices())"
                  [value]="texts(current.goalId)"
                  (valueChange)="change({ goalId: $event })"
                />
                @if (rateChoices()?.length) {
                  <pn-multi-select
                    [label]="t('filter.rate')"
                    [options]="rateOptions()"
                    [value]="texts(current.rateId)"
                    [disabled]="rateOptions().length === 0"
                    (valueChange)="change({ rateId: $event })"
                  />
                }
              </ft-filter-bar>
              <pn-segmented
                [label]="t('transaction.type')"
                [options]="types()"
                [value]="current.type ?? 'all'"
                (valueChange)="change({ type: typeOf($event) })"
              />
            </div>
          }
          <ft-booking-list
            [householdId]="households.activeId() ?? ''"
            [filter]="current"
            [goalNames]="goalNames()"
            [narrowed]="narrowed()"
            (resetFilters)="reset()"
            (missing)="load()"
            (back)="leave()"
          />
        } @else if (problem(); as error) {
          <ft-load-problem [error]="error" (retry)="load()" (back)="leave()" />
        } @else {
          <div [attr.aria-busy]="true">
            @if (skeleton()) {
              <pn-skeleton variant="block" height="240" />
            }
          </div>
        }
      </div>
    </ng-container>
  `,
})
export class BookingsPage {
  protected readonly households = inject(HouseholdsService);
  protected readonly online = inject(Connectivity).online;
  private readonly goals = inject(GoalsService);
  private readonly accounts = inject(AccountsService);
  private readonly rates = inject(RatesService);
  private readonly bookings = inject(BookingsService);
  private readonly link = inject(BookingLink);
  private readonly route = inject(ActivatedRoute);
  private readonly transloco = inject(TranslocoService);
  private readonly language = inject(LanguageService);
  private readonly query = toSignal(this.route.queryParamMap, { requireSync: true });
  private readonly format = inject(FormatService);
  protected readonly list = viewChild(BookingList);

  /** The years with bookings; `null` until they are known. */
  private readonly years = signal<{ householdId: string; years: readonly number[] } | null>(null);
  private readonly asked = computed(() => readFilter(this.query()));
  private readonly knownYears = computed(() => {
    const known = this.years();
    return known?.householdId === this.households.activeId() ? known.years : null;
  });
  protected readonly accountChoices = computed(() =>
    this.accounts.visible() ? this.accounts.list() : null,
  );
  protected readonly rateChoices = computed(() =>
    this.rates.visible() ? this.rates.list() : null,
  );

  /** What the address needs and the app does not know yet. */
  private readonly missing = computed<GoalsService | AccountsService | RatesService | null>(() => {
    const { accountId, rateId } = this.asked();
    if (this.goals.list() === null) return this.goals;
    if (accountId && this.accounts.visible() && !this.accountChoices()) return this.accounts;
    if (rateId && this.rates.visible() && !this.rateChoices()) return this.rates;
    return null;
  });

  /** The filters that are used; `null` while something the address names is not known yet. */
  protected readonly filter = computed<BookingFilter | null>(
    () => {
      const asked = this.asked();
      if (this.missing() !== null) return null;
      if (asked.year && this.knownYears() === null) return null;
      return this.fit(asked);
    },
    { equal: (a, b) => JSON.stringify(a) === JSON.stringify(b) },
  );
  protected readonly narrowed = computed(() => Object.keys(this.filter() ?? {}).length > 0);
  /** Why there is no filter. */
  protected readonly problem = computed(() => this.missing()?.error() ?? null);
  protected readonly skeleton = delayedLoading(
    computed(() => this.filter() === null && this.problem() === null),
  );

  protected readonly goalNames = computed(
    () => new Map(this.goals.list()?.map(({ id, name }) => [id, name])),
  );
  /** The goals on the chosen accounts. */
  protected readonly goalChoices = computed(() =>
    goalsOn(this.goals.list() ?? [], this.filter()?.accountId),
  );
  /** The savings rates of the chosen goals; without a choice those of the goals to choose from. */
  protected readonly rateOptions = computed(() => {
    const goals = chosenGoals(this.goalChoices(), this.filter()?.goalId);
    const rates = ratesOf(this.rateChoices() ?? [], goals);
    const names = rates.map((rate) => this.rateName(rate));
    return rates.map((rate) => {
      const name = this.rateName(rate);
      const twin = names.filter((other) => other === name).length > 1;
      return { value: rate.id, label: twin ? this.rateName(rate, true) : name };
    });
  });
  protected readonly yearOptions = computed(() =>
    texts(this.knownYears() ?? []).map((value) => ({ value, label: value })),
  );
  protected readonly monthOptions = computed(() =>
    MONTHS.map((month) => ({ value: `${month}`, label: this.format.month(month) })),
  );
  /** How many filters “Filters” hides below 840 px. */
  protected readonly hiddenFilters = computed(() => {
    const { month, accountId, goalId, rateId } = this.filter() ?? {};
    return [month, accountId, goalId, rateId].filter(Boolean).length;
  });
  /** B11 with the filters in use; none while they are not known, or nothing was booked at all. */
  protected readonly exportData = computed<ExportSheetData | null>(() => {
    const filter = this.filter();
    const householdId = this.households.activeId();
    const list = this.list();
    if (!filter || !householdId || !list?.known() || list.nothing()) return null;
    const accountNames = new Map(this.accountChoices()?.map(({ id, name }) => [id, name]));
    const rateNames = new Map(this.rateOptions().map(({ value, label }) => [value, label]));
    return { householdId, filter, accountNames, goalNames: this.goalNames(), rateNames };
  });
  protected readonly offlineHint = `ft-transactions-offline-${++nextId}`;
  protected readonly filtersOpen = signal(this.link.filtersOpen());
  protected readonly options = options;
  protected readonly texts = texts;
  protected readonly numbers = (values: readonly string[]): number[] => values.map(Number);
  protected readonly typeOf = typeOf;
  protected readonly types = computed(() => {
    this.language.lang();
    return typeSegments((key) => this.transloco.translate(key));
  });

  constructor() {
    readAgain(() => this.load());
    let household = this.households.activeId();
    effect(() => {
      const active = this.households.activeId();
      if (active === household) return;
      household = active;
      untracked(() => this.reset());
    });
    effect(() => {
      // Again when the user gets the right to see them.
      if (this.households.activeId() && this.goals.allowed()) untracked(() => this.load());
    });
    // “Undo” can bring back the only booking of a year.
    this.bookings.restored.pipe(takeUntilDestroyed()).subscribe(() => void this.loadYears());
  }

  /** What the filters offer; the list itself reads its entries. */
  protected load(): void {
    void this.goals.load();
    void this.accounts.load();
    void this.rates.load();
    void this.loadYears();
  }

  private async loadYears(): Promise<void> {
    const householdId = this.households.activeId();
    if (householdId === null) return;
    let years: readonly number[];
    try {
      years = await this.bookings.years(householdId);
    } catch {
      // The list works without them. Those of the address are possible, if not known to have bookings.
      years = this.asked().year ?? [];
    }
    if (householdId === this.households.activeId()) this.years.set({ householdId, years });
  }

  private fit(filter: BookingFilter): BookingFilter {
    return fitFilter(filter, {
      years: this.knownYears() ?? [],
      accounts: this.accountChoices(),
      goals: this.goals.list() ?? [],
      rates: this.rateChoices(),
    });
  }

  /** “Urlaub · €45.00 monthly”, if asked its first deposit, and that the rate has ended. */
  private rateName(rate: RateInfo, withStart = false): string {
    this.language.lang();
    return [
      this.goalNames().get(rate.goalId),
      this.format.rate(rate),
      ...(withStart
        ? [
            this.transloco.translate<string>('rate.from', {
              date: this.format.date(rate.startDate),
            }),
          ]
        : []),
      ...(rate.status === 'ended' ? [this.transloco.translate<string>('rate.ended')] : []),
    ].join(' · ');
  }

  /**
   * Changes one filter; the list starts with its first page again. What no longer fits, e.g. a goal on
   * another account, leaves the address too, so that it does not come back later.
   */
  protected change(change: { [K in keyof BookingFilter]: BookingFilter[K] | undefined }): void {
    const filter = filterParams({ ...this.filter(), ...change });
    this.link.changeQuery(this.route, addressParams(this.fit(filter)));
  }

  protected openFilters(open: boolean): void {
    this.filtersOpen.set(open);
    this.link.keepFiltersOpen(open);
  }

  protected reset(): void {
    this.link.changeQuery(this.route, {});
  }

  /** Where the user came from; after a direct visit the accounts, if the user can see them. */
  protected leave(): void {
    void this.link.leave(this.accounts.visible() ? '/accounts' : '/goals');
  }
}
