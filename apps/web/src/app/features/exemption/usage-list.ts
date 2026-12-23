import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  booleanAttribute,
  computed,
  inject,
  input,
  output,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { ExemptionUsageInfo, ExemptionUsagePage } from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnButton } from '@manni2805/pane/button';
import { PnEmptyState } from '@manni2805/pane/empty-state';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PnPagination } from '@manni2805/pane/pagination';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { PnSpinner } from '@manni2805/pane/spinner';
import { LoadProblem } from '../../building-blocks/load-problem/load-problem';
import { PagedList } from '../../building-blocks/paged-list/paged-list';
import { PagedListReader } from '../../building-blocks/paged-list/paged-list-reader';
import {
  ExemptionUsagesService,
  type UsageFilter,
} from '../../core/exemption/exemption-usages.service';
import { FormatService } from '../../core/format/format.service';
import { ExemptionLink } from './exemption-link';

/** Which usages of which year. */
type YearFilter = UsageFilter & { yearId: string };

/**
 * The usages of a tax year for a filter (S10, S12), the newest first, with their number and sum as the
 * API has them; how the pages work says `PagedList`. A row opens the usage (`open`), which the page
 * does, unless the list is `readOnly` (a shared household). It reads again when a usage of the year has changed.
 */
@Component({
  selector: 'ft-usage-list',
  imports: [
    LoadProblem,
    PnButton,
    PnEmptyState,
    PnList,
    PnListRow,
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
            @if (!preview()) {
              <div class="ft-booking-list-head">
                <p class="ft-booking-list-count ft-muted">
                  {{ t('exemption.usageCount', { n: list.total, sumCents: list.sumCents }) }}
                </p>
                @if (slow()) {
                  <pn-spinner [size]="20" />
                }
              </div>
            }
            <pn-list>
              @for (usage of list.items; track usage.id) {
                @let date = format.date(usage.usageDate);
                @let bank = bankNames()?.get(usage.orderId);
                @let line = bank ? t('exemption.usageLine', { date, bank }) : date;
                @let title = usage.note ?? t('exemption.usageOne');
                @if (readOnly()) {
                  <pn-list-row class="ft-row-sub-wrap" [attr.data-id]="usage.id">
                    <span pnTitle class="ft-long-name">{{ title }}</span>
                    <span pnSubtitle class="ft-long-name">{{ line }}</span>
                    <span pnValue>{{ format.money(usage.amountCents) }}</span>
                  </pn-list-row>
                } @else {
                  <pn-list-row
                    chevron
                    class="ft-row-sub-wrap"
                    [attr.data-id]="usage.id"
                    (click)="open.emit(usage)"
                  >
                    <span pnTitle class="ft-long-name">{{ title }}</span>
                    <span pnSubtitle class="ft-long-name">{{ line }}</span>
                    <span pnValue>{{ format.money(usage.amountCents) }}</span>
                  </pn-list-row>
                }
              }
            </pn-list>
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
            <pn-empty-state icon="coins" [title]="t('empty.usage.title')">
              @if (!readOnly()) {
                @if (startsOn(); as day) {
                  {{ t('empty.usage.notStarted', { date: format.date(day) }) }}
                } @else {
                  {{ t('empty.usage.body') }}
                }
              }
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
        } @else if (!preview() && list.items.length < list.total) {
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
    </ng-container>
  `,
})
export class UsageList extends PagedList<ExemptionUsageInfo, YearFilter, ExemptionUsagePage> {
  readonly householdId = input.required<string>();
  readonly yearId = input.required<string>();
  readonly filter = input.required<UsageFilter>();
  /** Names by the id of the order, where the list has the usages of several. */
  readonly bankNames = input<ReadonlyMap<string, string> | null>(null);
  readonly narrowed = input(false, { transform: booleanAttribute });
  /** Only the newest ones, without their number: the page leads to the others. */
  readonly preview = input(false, { transform: booleanAttribute });
  /** The rows only show the usages, and nothing says how to enter one. */
  readonly readOnly = input(false, { transform: booleanAttribute });
  /** The first day of a year that has not started: until then there can be no usage. */
  readonly startsOn = input<string | null>(null);
  readonly open = output<ExemptionUsageInfo>();
  readonly resetFilters = output();
  /** The API does not know something in the filter (any more). */
  readonly missing = output();
  /** “Back” on the page that does not exist. */
  readonly back = output();

  private readonly usages = inject(ExemptionUsagesService);
  private readonly transloco = inject(TranslocoService);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  protected readonly format = inject(FormatService);
  protected readonly link = inject(ExemptionLink);
  protected readonly reader = new PagedListReader<YearFilter, ExemptionUsagePage>({
    page: ({ filter: { yearId, ...filter } }, paging) => this.usages.list(yearId, filter, paging),
    first: ({ filter: { yearId, ...filter } }, count) => this.usages.first(yearId, filter, count),
  });
  protected readonly source = computed(() => ({
    householdId: this.householdId(),
    filter: { yearId: this.yearId(), ...this.filter() },
  }));

  constructor() {
    super();
    this.usages.changed.pipe(takeUntilDestroyed()).subscribe((yearId) => {
      if (yearId === this.yearId()) this.read();
    });
  }

  protected onMissing(): void {
    this.missing.emit();
  }

  protected countText({ total, sumCents }: ExemptionUsagePage): string {
    return this.transloco.translate('exemption.usageCount', { n: total, sumCents });
  }

  protected focusRow(id: string): boolean {
    const row = this.element.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"] .pn-row`);
    // A row that opens nothing is no stop of the Tab key, but the way on after “Load more”.
    if (row && this.readOnly()) row.tabIndex = -1;
    row?.focus();
    return row !== null;
  }
}
