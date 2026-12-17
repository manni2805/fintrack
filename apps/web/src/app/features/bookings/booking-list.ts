import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  booleanAttribute,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnButton } from '@manni2805/pane/button';
import { PnEmptyState } from '@manni2805/pane/empty-state';
import { PnPagination } from '@manni2805/pane/pagination';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { PnSpinner } from '@manni2805/pane/spinner';
import { BookingRows } from '../../building-blocks/booking-rows/booking-rows';
import { LoadProblem } from '../../building-blocks/load-problem/load-problem';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { PageFocus, isFocusLost } from '../../building-blocks/page-focus/page-focus';
import { type BookingFilter, BookingsService } from '../../core/bookings/bookings.service';
import { WideLayout } from '../../core/layout/wide-layout';
import { readPage } from './booking-filter';
import { BookingLink } from './booking-link';
import {
  BookingListReader,
  LIST_PAGE_SIZE,
  type ListRequest,
  type ListState,
  sameList,
} from './booking-list-reader';

/**
 * The entries of S08 and S04 for a filter, with their number: ten per page, from 840 px with
 * `pn-pagination`, below with “Load more”. The page is in the address (`page`), so that Back and a
 * reload show the same entries; below 840 px it means everything up to that page.
 *
 * After a change of the filter the number is announced; the focus stays where it is. After “Load more”
 * the first new entry gets it, after Back from S05 the booking that was opened.
 */
@Component({
  selector: 'ft-booking-list',
  imports: [
    BookingRows,
    LoadProblem,
    PnButton,
    PnEmptyState,
    PnPagination,
    PnSkeleton,
    PnSpinner,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ft-stack' },
  template: `
    <ng-container *transloco="let t">
      <p class="ft-visually-hidden" role="status">{{ announced() }}</p>
      @if (reader.shown(); as list) {
        <div class="ft-booking-list ft-stack" [attr.aria-busy]="reader.busy() || null">
          @if (list.total > 0) {
            <div class="ft-booking-list-head">
              <p class="ft-booking-list-count ft-muted">
                {{ t('transaction.count', { n: list.total }) }}
              </p>
              @if (slow()) {
                <pn-spinner [size]="20" />
              }
            </div>
            <ft-booking-rows
              [bookings]="list.items"
              [goalNames]="goalNames()"
              (open)="link.open($event)"
            />
          } @else if (!nothing()) {
            <pn-empty-state icon="search" [title]="t('empty.filter.title')">
              <button
                pnButton
                pnAction
                variant="tinted"
                type="button"
                (click)="resetFilters.emit()"
              >
                {{ t('empty.filter.action') }}
              </button>
            </pn-empty-state>
          } @else {
            <pn-empty-state icon="arrow-left-right" [title]="t('empty.transactions.title')">
              {{ t('empty.transactions.body') }}
            </pn-empty-state>
          }
        </div>
      } @else if (!reader.error()) {
        <div [attr.aria-busy]="true">
          @if (skeleton()) {
            <pn-skeleton variant="block" height="240" />
          }
        </div>
      }
      <!-- Below the entries: there the next ones are missing. -->
      @if (reader.error(); as error) {
        <ft-load-problem [error]="error" (retry)="read()" (back)="back.emit()" />
      }
      @if (reader.shown(); as list) {
        @if (list.paged) {
          @if (pages(list) > 1) {
            <pn-pagination [page]="list.page" [count]="pages(list)" (pageChange)="goTo($event)" />
          }
        } @else if (list.items.length < list.total) {
          @if (preview()) {
            <button pnButton variant="plain" type="button" (click)="showAll.emit()">
              {{ t('transaction.showAll', { n: list.total }) }}
            </button>
          } @else {
            <button
              #moreButton
              pnButton
              variant="tinted"
              type="button"
              block
              [loading]="loadingMore()"
              (click)="more(list)"
            >
              {{ t('transaction.loadMore') }}
            </button>
          }
        }
      }
    </ng-container>
  `,
})
export class BookingList {
  readonly householdId = input.required<string>();
  readonly filter = input.required<BookingFilter>();
  /** Names by the id of the goal, where the list has the bookings of several. */
  readonly goalNames = input<ReadonlyMap<string, string> | null>(null);
  /** The user has set a filter: without entries “Reset filters” is offered. */
  readonly narrowed = input(false, { transform: booleanAttribute });
  /** Only the first entries, with “Show all n” instead of the next ones. */
  readonly preview = input(false, { transform: booleanAttribute });
  readonly resetFilters = output();
  readonly showAll = output();
  /** The API does not know something in the filter (any more). */
  readonly missing = output();
  /** “Back” on the page that does not exist. */
  readonly back = output();

  protected readonly link = inject(BookingLink);
  private readonly route = inject(ActivatedRoute);
  private readonly transloco = inject(TranslocoService);
  private readonly focus = inject(PageFocus);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly wide = inject(WideLayout).wide;
  private readonly query = toSignal(this.route.queryParamMap, { requireSync: true });
  private readonly rows = viewChild(BookingRows);
  private readonly moreButton = viewChild('moreButton', { read: ElementRef<HTMLElement> });

  protected readonly reader = new BookingListReader();
  /** Whether `narrowed` was true for the entries that are shown, while others may be loading. */
  private readonly shownNarrowed = signal(false);
  /** Whether anything is known to show: the entries, or that there are none. */
  readonly known = computed(() => this.reader.shown() !== null);
  /** Nothing was booked at all, so there is nothing to filter either. */
  readonly nothing = computed(() => this.reader.shown()?.total === 0 && !this.shownNarrowed());
  private readonly request = computed<ListRequest>(
    () => ({
      householdId: this.householdId(),
      filter: this.filter(),
      page: this.preview() ? 1 : readPage(this.query()),
      paged: this.wide() && !this.preview(),
    }),
    { equal: (a, b) => sameList(a, b) && a.page === b.page && a.paged === b.paged },
  );

  /** The new number after a change of the filter, for screen readers. */
  protected readonly announced = signal('');
  protected readonly skeleton = delayedLoading(
    computed(() => this.reader.shown() === null && this.reader.error() === null),
  );
  private readonly isLoadingMore = computed(() => {
    const shown = this.reader.shown();
    const request = this.request();
    return this.reader.busy() && shown !== null && asksForMore(shown, request);
  });
  protected readonly loadingMore = delayedLoading(this.isLoadingMore, LOADING_DELAY.button);
  protected readonly slow = delayedLoading(
    computed(() => this.reader.busy() && !this.isLoadingMore()),
  );

  constructor() {
    effect(() => {
      this.request();
      untracked(() => this.read());
    });
    // “Undo” after a delete on S05, which led back here.
    inject(BookingsService)
      .restored.pipe(takeUntilDestroyed())
      .subscribe(({ booking }) => {
        if (booking.householdId === this.householdId()) this.read();
      });
  }

  protected read(): void {
    void this.show(this.request());
  }

  private async show(request: ListRequest): Promise<void> {
    const before = this.reader.shown();
    const filtered = before !== null && !sameList(before, request);
    const narrowed = this.narrowed();
    // Empty first, so that the same number is said again.
    if (filtered) this.announced.set('');
    const result = await this.reader.read(request);
    const shown = this.reader.shown();
    if (result === 'failed') {
      if (this.reader.error()?.status === 404) this.missing.emit();
      if (before) this.offerRetry();
    }
    if (result !== 'shown' || !shown) return;
    this.shownNarrowed.set(narrowed);
    if (filtered) {
      this.announced.set(this.transloco.translate('transaction.count', { n: shown.total }));
    }
    this.placeFocus(before, shown);
  }

  /** “Load more” is disabled while it reads and loses the focus; then “Retry” is the way on. */
  private offerRetry(): void {
    afterNextRender(
      () => {
        if (!isFocusLost(this.document)) return;
        const retry = this.host.querySelector<HTMLElement>('ft-load-problem button');
        if (retry) retry.focus();
        else this.focus.keep();
      },
      { injector: this.injector },
    );
  }

  /** Runs before the new entries are rendered, while the old ones still have the focus. */
  private placeFocus(before: ListState | null, shown: ListState): void {
    const active = this.document.activeElement;
    const inside = this.host.contains(active);
    const loadedMore =
      before !== null &&
      asksForMore(before, shown) &&
      (isFocusLost(this.document) || active === this.moreButton()?.nativeElement);
    const turned = before !== null && before.page !== shown.page;
    const opened = before === null ? this.link.takeOpened() : null;
    afterNextRender(
      () => {
        const focus = (index: number) => {
          const booking = shown.items[index];
          if (!booking || !this.rows()?.focus(booking.id)) this.focus.keep();
        };
        if (opened) {
          this.document.defaultView?.scrollTo({ top: opened.scrollY, behavior: 'instant' });
          if (!isFocusLost(this.document)) return;
          if (!this.rows()?.focus(opened.id)) this.focus.keep();
        } else if (loadedMore) {
          focus(Math.min(before.items.length, shown.items.length - 1));
        } else if ((inside || turned) && isFocusLost(this.document)) {
          focus(0);
        }
      },
      { injector: this.injector },
    );
  }

  protected pages({ total }: ListState): number {
    return Math.ceil(total / LIST_PAGE_SIZE);
  }

  protected goTo(page: number): void {
    // The first page needs no place in the address.
    this.link.changeQuery(this.route, {
      ...this.route.snapshot.queryParams,
      page: page > 1 ? page : undefined,
    });
  }

  protected more({ page }: ListState): void {
    // After a failure the address already has the page.
    if (this.request().page === page + 1) this.read();
    else this.goTo(page + 1);
  }
}

/** Whether `after` is the same list as `before` with the next entries below it. */
function asksForMore(before: ListRequest, after: ListRequest): boolean {
  return !before.paged && !after.paged && sameList(before, after) && after.page > before.page;
}
