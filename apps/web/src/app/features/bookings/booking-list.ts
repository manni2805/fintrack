import {
  ChangeDetectionStrategy,
  Component,
  booleanAttribute,
  computed,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { BookingInfo } from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnButton } from '@manni2805/pane/button';
import { PnEmptyState } from '@manni2805/pane/empty-state';
import { PnPagination } from '@manni2805/pane/pagination';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { PnSpinner } from '@manni2805/pane/spinner';
import { BookingRows } from '../../building-blocks/booking-rows/booking-rows';
import { LoadProblem } from '../../building-blocks/load-problem/load-problem';
import { PagedList } from '../../building-blocks/paged-list/paged-list';
import type { ListPart } from '../../core/api/first-entries';
import { type BookingFilter, BookingsService } from '../../core/bookings/bookings.service';
import { BookingLink } from './booking-link';
import { BookingListReader } from './booking-list-reader';

/** The entries of S08 and S04 for a filter, with their number; how it works says `PagedList`. */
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
        <ft-load-problem entries [error]="error" (retry)="read()" (back)="back.emit()" />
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
export class BookingList extends PagedList<BookingInfo, BookingFilter, ListPart<BookingInfo>> {
  readonly householdId = input.required<string>();
  readonly filter = input.required<BookingFilter>();
  /** Names by the id of the goal, where the list has the bookings of several. */
  readonly goalNames = input<ReadonlyMap<string, string> | null>(null);
  readonly narrowed = input(false, { transform: booleanAttribute });
  /** With “Show all n” instead of the next entries. */
  readonly preview = input(false, { transform: booleanAttribute });
  readonly resetFilters = output();
  readonly showAll = output();
  /** The API does not know something in the filter (any more). */
  readonly missing = output();
  /** “Back” on the page that does not exist. */
  readonly back = output();

  protected readonly link = inject(BookingLink);
  protected readonly reader = new BookingListReader();
  protected readonly source = computed(() => ({
    householdId: this.householdId(),
    filter: this.filter(),
  }));
  private readonly transloco = inject(TranslocoService);
  private readonly rows = viewChild(BookingRows);

  constructor() {
    super();
    // “Undo” after a delete on S05, which led back here.
    inject(BookingsService)
      .restored.pipe(takeUntilDestroyed())
      .subscribe(({ booking }) => {
        if (booking.householdId === this.householdId()) this.read();
      });
  }

  protected onMissing(): void {
    this.missing.emit();
  }

  protected countText({ total }: ListPart<BookingInfo>): string {
    return this.transloco.translate('transaction.count', { n: total });
  }

  protected focusRow(id: string): boolean {
    return this.rows()?.focus(id) ?? false;
  }
}
