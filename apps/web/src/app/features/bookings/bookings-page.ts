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
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnSegmented } from '@manni2805/pane/segmented';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { LoadProblem } from '../../building-blocks/load-problem/load-problem';
import { delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { AccountsService } from '../../core/accounts/accounts.service';
import { type BookingFilter, BookingsService } from '../../core/bookings/bookings.service';
import { GoalsService } from '../../core/goals/goals.service';
import { HouseholdsService } from '../../core/households/households.service';
import { Connectivity } from '../../core/network/connectivity';
import { LanguageService } from '../../i18n/language.service';
import { filterParams, fitFilter, readFilter } from './booking-filter';
import { BookingLink } from './booking-link';
import { BookingList } from './booking-list';
import { typeOf, typeSegments } from './booking-type-filter';

/**
 * S08 · All transactions: the bookings of the active household, with filters that live in the address
 * (`readFilter()`). What the address names is checked against the accounts, goals and years of the
 * household before anything is asked for. A switch of the household drops the filters.
 */
@Component({
  selector: 'ft-bookings-page',
  imports: [
    BookingList,
    LoadProblem,
    PageHeader,
    PnBanner,
    PnSegmented,
    PnSkeleton,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <ft-page-header [title]="t('transaction.title')" (navigate)="leave()" />
      <div class="ft-page">
        @if (filter(); as current) {
          @if (!online() && found() !== null) {
            <pn-banner tone="warning" [title]="t('offline.title')">
              {{ t('offline.sheetHint') }}
            </pn-banner>
          }
          @if (found() !== 0 || narrowed()) {
            <pn-segmented
              [label]="t('transaction.type')"
              [options]="types()"
              [value]="current.type ?? 'all'"
              (valueChange)="change({ type: typeOf($event) })"
            />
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
  private readonly bookings = inject(BookingsService);
  private readonly link = inject(BookingLink);
  private readonly route = inject(ActivatedRoute);
  private readonly transloco = inject(TranslocoService);
  private readonly language = inject(LanguageService);
  private readonly query = toSignal(this.route.queryParamMap, { requireSync: true });
  private readonly list = viewChild(BookingList);

  /** The years with bookings; `null` until they are known. */
  private readonly years = signal<{ householdId: string; years: readonly number[] } | null>(null);
  private readonly asked = computed(() => readFilter(this.query()));
  private readonly accountChoices = computed(() =>
    this.accounts.visible() ? this.accounts.list() : null,
  );

  /** The filters that are used; `null` while something the address names is not known yet. */
  protected readonly filter = computed<BookingFilter | null>(
    () => {
      const asked = this.asked();
      const goals = this.goals.list();
      const accounts = this.accountChoices();
      const known = this.years();
      const years = known?.householdId === this.households.activeId() ? known.years : null;
      if (goals === null) return null;
      if (asked.accountId && this.accounts.visible() && accounts === null) return null;
      if (asked.year && years === null) return null;
      return fitFilter(asked, { years: years ?? [], accounts, goals });
    },
    { equal: (a, b) => JSON.stringify(a) === JSON.stringify(b) },
  );
  protected readonly narrowed = computed(() => Object.keys(this.filter() ?? {}).length > 0);
  /** Why there is no filter. */
  protected readonly problem = computed(() =>
    this.goals.list() === null ? this.goals.error() : this.accounts.error(),
  );
  protected readonly skeleton = delayedLoading(
    computed(() => this.filter() === null && this.problem() === null),
  );
  /** How many bookings the filters find; `null` until that is known. */
  protected readonly found = computed(() => this.list()?.total() ?? null);
  protected readonly goalNames = computed(
    () => new Map(this.goals.list()?.map(({ id, name }) => [id, name])),
  );
  protected readonly typeOf = typeOf;
  protected readonly types = computed(() => {
    this.language.lang();
    return typeSegments((key) => this.transloco.translate(key));
  });

  constructor() {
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

  /** Changes one filter; the list starts with its first page again. */
  protected change(change: { [K in keyof BookingFilter]: BookingFilter[K] | undefined }): void {
    this.link.changeQuery(this.route, filterParams({ ...this.filter(), ...change }));
  }

  protected reset(): void {
    this.link.changeQuery(this.route, {});
  }

  /** Where the user came from; after a direct visit the accounts, if the user can see them. */
  protected leave(): void {
    void this.link.leave(this.accounts.visible() ? '/accounts' : '/goals');
  }
}
