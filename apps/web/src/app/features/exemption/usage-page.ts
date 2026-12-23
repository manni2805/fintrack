import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  untracked,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import type { ExemptionUsageInfo } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnEmptyState } from '@manni2805/pane/empty-state';
import { PnFieldGroup } from '@manni2805/pane/field-group';
import { PnIconButton } from '@manni2805/pane/icon-button';
import { PnIconGroup } from '@manni2805/pane/icon-group';
import { PnMultiSelect } from '@manni2805/pane/multi-select';
import { PnSegmented } from '@manni2805/pane/segmented';
import { PnSelect } from '@manni2805/pane/select';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { PnTooltip } from '@manni2805/pane/tooltip';
import { LoadProblem } from '../../building-blocks/load-problem/load-problem';
import { delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { OfflineBanner } from '../../building-blocks/offline-banner/offline-banner';
import { PageFocus } from '../../building-blocks/page-focus/page-focus';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { CLOCK } from '../../core/clock';
import type { UsageFilter } from '../../core/exemption/exemption-usages.service';
import { ExemptionService } from '../../core/exemption/exemption.service';
import { FormatService } from '../../core/format/format.service';
import { HouseholdsService } from '../../core/households/households.service';
import { Connectivity } from '../../core/network/connectivity';
import { readAgain } from '../../core/network/read-again';
import { accountBank } from '../accounts/account-view';
import { NotificationBell } from '../notifications/notification-bell';
import { ExemptionActions } from './exemption-actions';
import {
  MAX_YEAR_SEGMENTS,
  chooseHolder,
  chooseYear,
  currentTaxYear,
  holderChoices,
  readYear,
} from './exemption-choice';
import { ExemptionLink, exemptionUrl } from './exemption-link';
import { leaveWhenHidden } from './leave-when-hidden';
import { NothingShared } from './nothing-shared';
import { SharedBanner } from './shared-banner';
import { usageDays } from './usage-days';
import { UsageList } from './usage-list';

const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

/**
 * S12 · Usage: all usages of a holder in a tax year; in a shared household those of the holders shared
 * into it, only to look at (`canChange`). The year, the holder and the filters live in the address
 * (`year`, `holder`, `order`, `month`). What does not exist there is left out before anything is asked
 * for: the API answers 404 to an order the year does not have.
 */
@Component({
  selector: 'ft-usage-page',
  imports: [
    LoadProblem,
    NothingShared,
    NotificationBell,
    OfflineBanner,
    PageHeader,
    PnEmptyState,
    PnFieldGroup,
    PnIconButton,
    PnIconGroup,
    PnMultiSelect,
    PnSegmented,
    PnSelect,
    PnSkeleton,
    PnTooltip,
    SharedBanner,
    TranslocoDirective,
    UsageList,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <ft-page-header [title]="t('exemption.usage')" (navigate)="leave()">
        <pn-icon-group pnTrailing [label]="t('exemption.usage')">
          <ft-notification-bell />
          @if (canChange() && year() && started()) {
            <pn-tooltip side="start" [label]="t('exemption.usageForm.add')">
              <button
                pnIconButton
                variant="plain"
                icon="plus"
                aria-haspopup="dialog"
                [label]="t('exemption.usageForm.add')"
                [disabled]="!online()"
                (click)="add()"
              ></button>
            </pn-tooltip>
          }
        </pn-icon-group>
      </ft-page-header>
      <div class="ft-page">
        @if (choices()) {
          @if (!online()) {
            <ft-offline-banner />
          }
          @if (holder(); as shown) {
            @if (!canChange()) {
              <ft-shared-banner [holder]="shown" />
            }
            <p class="ft-goal-name ft-muted ft-long-name">
              {{ t('exemption.orderForm.about', { year: taxYear(), name: names() }) }}
            </p>
          }
          @if (!holder()) {
            <ft-nothing-shared />
          } @else if (yearId() === null) {
            <pn-empty-state icon="percent" [title]="t('empty.exemption.title')">
              {{ t('empty.exemption.body') }}
            </pn-empty-state>
          } @else {
            <div class="ft-exemption-pickers">
              @if (yearOptions().length > maxSegments) {
                <pn-select
                  name="year"
                  [label]="t('filter.year')"
                  [options]="yearOptions()"
                  [value]="'' + taxYear()"
                  (valueChange)="showYear($event)"
                />
              } @else if (yearOptions().length > 1) {
                <pn-field-group [label]="t('filter.year')">
                  <pn-segmented
                    [label]="t('filter.year')"
                    [options]="yearOptions()"
                    [value]="'' + taxYear()"
                    (valueChange)="showYear($event)"
                  />
                </pn-field-group>
              }
              @if (year() && !list()?.nothing()) {
                @if (orderOptions().length > 1) {
                  <pn-multi-select
                    [label]="t('exemption.usageForm.order')"
                    [options]="orderOptions()"
                    [value]="orders()"
                    (valueChange)="change({ order: $event })"
                  />
                }
                <pn-multi-select
                  [label]="t('filter.month')"
                  [options]="monthOptions()"
                  [value]="months()"
                  (valueChange)="change({ month: $event })"
                />
              }
            </div>
            @if (year(); as shown) {
              <ft-usage-list
                [householdId]="shown.householdId"
                [readOnly]="!canChange()"
                [yearId]="shown.id"
                [filter]="filter()"
                [bankNames]="bankNames()"
                [narrowed]="orders().length + months().length > 0"
                [startsOn]="started() ? null : shown.taxYear + '-01-01'"
                (open)="edit($event)"
                (resetFilters)="change({ order: [], month: [] })"
                (missing)="readYear()"
                (back)="leave()"
              />
            } @else if (!yearError()) {
              <div [attr.aria-busy]="true">
                @if (skeleton()) {
                  <pn-skeleton variant="block" height="240" />
                }
              </div>
            }
          }
          @if (outdated(); as error) {
            <ft-load-problem [error]="error" (retry)="retry()" (back)="leave()" />
          }
        } @else if (exemption.error(); as error) {
          <ft-load-problem [error]="error" (retry)="retry()" (back)="leave()" />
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
export class UsagePage {
  protected readonly exemption = inject(ExemptionService);
  protected readonly online = inject(Connectivity).online;
  private readonly households = inject(HouseholdsService);
  private readonly actions = inject(ExemptionActions);
  private readonly link = inject(ExemptionLink);
  private readonly focus = inject(PageFocus);
  private readonly format = inject(FormatService);
  private readonly now = inject(CLOCK);
  private readonly route = inject(ActivatedRoute);
  private readonly query = toSignal(this.route.queryParamMap, { requireSync: true });
  protected readonly list = viewChild(UsageList);
  protected readonly maxSegments = MAX_YEAR_SEGMENTS;
  protected readonly canChange = this.exemption.canChange;

  /** `null` until the persons and the years are known. */
  protected readonly choices = computed(() => {
    const persons = this.canChange() ? this.exemption.persons() : [];
    const years = this.exemption.years();
    return persons && years ? holderChoices(persons, years) : null;
  });
  protected readonly holder = computed(() => {
    const query = this.query();
    const year = readYear(query.get('year')) ?? currentTaxYear(this.now());
    return chooseHolder(this.choices() ?? [], query.get('holder'), year);
  });
  protected readonly names = computed(() =>
    (this.holder()?.persons ?? []).map(({ name }) => name).join(' & '),
  );
  /** The years of the holder that have orders: only these can have usages. */
  private readonly years = computed(() =>
    (this.holder()?.years ?? []).filter(({ orderCount }) => orderCount > 0),
  );
  protected readonly yearOptions = computed(() =>
    this.years().map(({ taxYear }) => ({ value: `${taxYear}`, label: `${taxYear}` })),
  );
  protected readonly taxYear = computed(() =>
    chooseYear(
      this.years().map(({ taxYear }) => taxYear),
      this.query().get('year'),
      this.now(),
    ),
  );
  protected readonly yearId = computed(
    () => this.years().find(({ taxYear }) => taxYear === this.taxYear())?.id ?? null,
  );
  protected readonly year = computed(() => {
    const id = this.yearId();
    return id === null ? null : this.exemption.year(id);
  });
  protected readonly yearError = computed(() => {
    const id = this.yearId();
    return id === null ? null : this.exemption.yearError(id);
  });
  /** Why what the page shows is missing or may not be up to date. */
  protected readonly outdated = computed(() => this.exemption.error() ?? this.yearError());
  protected readonly skeleton = delayedLoading(
    computed(() => this.year() === null && this.outdated() === null),
  );
  /** From October on there can be orders for the next year, which has no day for a usage yet. */
  protected readonly started = computed(() => usageDays(this.taxYear(), this.now()) !== null);

  protected readonly bankNames = computed(
    () => new Map(this.year()?.orders.map((order) => [order.id, accountBank(order) ?? ''])),
  );
  protected readonly orderOptions = computed(() =>
    [...this.bankNames()].map(([value, label]) => ({ value, label })),
  );
  protected readonly monthOptions = computed(() =>
    MONTHS.map((month) => ({ value: `${month}`, label: this.format.month(month) })),
  );
  protected readonly orders = computed(() =>
    known(this.query().getAll('order'), [...this.bankNames().keys()]),
  );
  protected readonly months = computed(() =>
    known(this.query().getAll('month'), MONTHS.map(String)),
  );
  protected readonly filter = computed<UsageFilter>(() => {
    const orderId = this.orders();
    const month = this.months().map((one) => `${this.taxYear()}-${one.padStart(2, '0')}`);
    return {
      ...(orderId.length > 0 && { orderId }),
      ...(month.length > 0 && { month }),
    };
  });

  constructor() {
    readAgain(() => {
      void this.exemption.load();
      void this.readYear();
    });
    leaveWhenHidden();
    effect(() => {
      if (this.households.activeId() && this.exemption.available()) {
        untracked(() => void this.exemption.load());
      }
    });
    effect(() => {
      if (this.yearId() !== null) untracked(() => void this.readYear());
    });
  }

  protected async readYear(): Promise<void> {
    const id = this.yearId();
    if (id !== null) await this.exemption.loadYear(id);
  }

  protected async retry(): Promise<void> {
    await Promise.all([this.exemption.load(), this.readYear()]);
    // “Retry” had the focus and is gone.
    this.focus.keep();
  }

  protected showYear(year: string | undefined): void {
    // The orders belong to a year, the months to every one.
    this.change({ year, order: [] });
  }

  /** The list starts with its first page again, and the address names what the page shows. */
  protected change(change: { year?: string; order?: string[]; month?: string[] }): void {
    this.link.changeQuery(this.route, {
      year: this.taxYear(),
      holder: this.holder()?.id,
      order: this.orders(),
      month: this.months(),
      ...change,
    });
  }

  /** B13, with the order if exactly one is chosen. */
  protected add(): void {
    const year = this.year();
    const [orderId, ...others] = this.orders();
    if (year) void this.actions.openUsage({ year, orderId: others.length ? undefined : orderId });
  }

  /** B14. */
  protected edit(usage: ExemptionUsageInfo): void {
    const year = this.year();
    if (year) void this.actions.openUsage({ year, orderId: usage.orderId, usage });
  }

  /** Where the user came from; after a direct visit S09 with the same year and holder. */
  protected leave(): void {
    const holder = this.holder();
    void this.link.leave(holder ? exemptionUrl(this.taxYear(), holder.id) : '/exemption');
  }
}

/** The values that exist, in their own order and once each. */
const known = (asked: readonly string[], values: readonly string[]): string[] =>
  values.filter((value) => asked.includes(value));
