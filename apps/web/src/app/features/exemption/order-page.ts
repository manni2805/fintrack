import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import {
  ErrorCode,
  type ExemptionOrderInfo,
  type ExemptionUsageInfo,
  type ExemptionYearDetail,
  exemptionUsedPercent,
} from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnAmount } from '@manni2805/pane/amount';
import { PnBadge } from '@manni2805/pane/badge';
import { PnButton } from '@manni2805/pane/button';
import { PnCard } from '@manni2805/pane/card';
import { PnIconButton } from '@manni2805/pane/icon-button';
import { PnIconGroup } from '@manni2805/pane/icon-group';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { type PnMenuItem, PnMenu, PnMenuTrigger } from '@manni2805/pane/menu';
import { PnProgressBar } from '@manni2805/pane/progress-bar';
import { PnSectionHeader } from '@manni2805/pane/section-header';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { PnStat } from '@manni2805/pane/stat';
import { PnStatGroup } from '@manni2805/pane/stat-group';
import { PnTooltip } from '@manni2805/pane/tooltip';
import { LoadProblem } from '../../building-blocks/load-problem/load-problem';
import { delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { OfflineBanner } from '../../building-blocks/offline-banner/offline-banner';
import { PageFocus } from '../../building-blocks/page-focus/page-focus';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { ApiError } from '../../core/api/api-error';
import { CLOCK } from '../../core/clock';
import { ExemptionUsagesService } from '../../core/exemption/exemption-usages.service';
import { ExemptionService } from '../../core/exemption/exemption.service';
import { FormatService } from '../../core/format/format.service';
import { HouseholdRecordPage } from '../../core/households/household-record';
import { HouseholdsService } from '../../core/households/households.service';
import { Connectivity } from '../../core/network/connectivity';
import { readAgain } from '../../core/network/read-again';
import { LanguageService } from '../../i18n/language.service';
import { accountBank } from '../accounts/account-view';
import { NotificationBell } from '../notifications/notification-bell';
import { ExemptionActions } from './exemption-actions';
import { ExemptionLink, exemptionUrl } from './exemption-link';
import { leaveWhenHidden } from './leave-when-hidden';
import { orderBadge } from './order-badge';
import { SharedBanner } from './shared-banner';
import { usageDays } from './usage-days';
import { UsageList } from './usage-list';

/**
 * S10 · Exemption order: one order with its usages. An order the user cannot see does not exist (404,
 * ADR 0011). The order and its sums are those of its year in `ExemptionService`, so the page follows
 * every change of an order or a usage. In a shared household it only shows them (`canChange`); a link
 * to an order opens the household where it is shared.
 */
@Component({
  selector: 'ft-order-page',
  imports: [
    LoadProblem,
    NotificationBell,
    OfflineBanner,
    PageHeader,
    PnAmount,
    PnBadge,
    PnButton,
    PnCard,
    PnIconButton,
    PnIconGroup,
    PnList,
    PnListRow,
    PnMenu,
    PnMenuTrigger,
    PnProgressBar,
    PnSectionHeader,
    PnSkeleton,
    PnStat,
    PnStatGroup,
    PnTooltip,
    SharedBanner,
    TranslocoDirective,
    UsageList,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <ft-page-header [title]="bank() ?? t('exemption.order')" (navigate)="leave()">
        <pn-icon-group pnTrailing [label]="t('exemption.order')">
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
              <pn-menu #menu [label]="t('exemption.order')" [items]="menuItems()" />
            </pn-tooltip>
          }
        </pn-icon-group>
      </ft-page-header>
      <div class="ft-page">
        @if (order(); as current) {
          @if (year(); as shown) {
            @if (!online()) {
              <ft-offline-banner />
            }
            @if (!canChange()) {
              <ft-shared-banner [holder]="shown.holder" />
            }
            <div class="ft-stack">
              <p class="ft-goal-name ft-muted ft-long-name">
                {{ t('exemption.orderForm.about', { year: shown.taxYear, name: names() }) }}
              </p>
              <pn-card class="ft-exemption-card">
                <div>
                  <p class="t-subhead">{{ t('exemption.usedIn', { year: shown.taxYear }) }}</p>
                  <pn-amount class="t-numeral" [value]="format.money(current.usedCents)" />
                  <p class="t-footnote ft-muted ft-exemption-order">
                    {{ t('exemption.ofOrder', { amountCents: current.amountCents }) }}
                    @if (badge(); as key) {
                      <pn-badge tone="warning">{{ t(key) }}</pn-badge>
                    }
                  </p>
                </div>
                <pn-progress-bar
                  [label]="t('exemption.usedLabel', { bank: bank() })"
                  [value]="current.usedCents"
                  [max]="current.amountCents"
                />
              </pn-card>
              <pn-stat-group>
                <pn-stat [label]="t('exemption.orderAmount')">
                  <span pnValue>{{ format.money(current.amountCents) }}</span>
                </pn-stat>
                <pn-stat [label]="t('exemption.usedShare')">
                  <span pnValue>{{ share() }}</span>
                </pn-stat>
                <pn-stat [label]="t('exemption.stillFree')">
                  <span pnValue>{{ format.money(current.amountCents - current.usedCents) }}</span>
                </pn-stat>
              </pn-stat-group>
            </div>
            <section>
              <pn-section-header [title]="t('exemption.usage')">
                @if (canChange() && started()) {
                  <button
                    pnButton
                    pnAction
                    variant="tinted"
                    size="sm"
                    type="button"
                    aria-haspopup="dialog"
                    [disabled]="!online()"
                    (click)="openUsage()"
                  >
                    {{ t('exemption.usageForm.add') }}
                  </button>
                }
              </pn-section-header>
              <ft-usage-list
                preview
                [readOnly]="!canChange()"
                [householdId]="current.householdId"
                [yearId]="shown.id"
                [filter]="filter()"
                [startsOn]="started() ? null : shown.taxYear + '-01-01'"
                (open)="openUsage($event)"
                (missing)="load()"
                (back)="leave()"
              />
              @if (current.usedCents > 0) {
                <pn-list>
                  <pn-list-row
                    chevron
                    [title]="t('exemption.allUsages')"
                    [subtitle]="t('exemption.allUsagesHint')"
                    (click)="link.openUsages(shown, current.id)"
                  />
                </pn-list>
              }
            </section>
          }
        }
        @if (problem(); as error) {
          <ft-load-problem [error]="error" (retry)="retry()" (back)="leave()" />
        } @else if (!year()) {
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
export class OrderPage {
  private readonly exemption = inject(ExemptionService);
  private readonly usages = inject(ExemptionUsagesService);
  private readonly households = inject(HouseholdsService);
  private readonly actions = inject(ExemptionActions);
  protected readonly link = inject(ExemptionLink);
  private readonly focus = inject(PageFocus);
  private readonly now = inject(CLOCK);
  private readonly transloco = inject(TranslocoService);
  private readonly language = inject(LanguageService);
  protected readonly format = inject(FormatService);
  protected readonly online = inject(Connectivity).online;
  protected readonly canChange = this.exemption.canChange;
  private readonly page = new HouseholdRecordPage<ExemptionOrderInfo, ExemptionYearDetail>({
    get: (id) => this.usages.order(id),
    shownIn: ({ exemptionYearId: id, householdId }) =>
      this.exemption.householdShowing({ id, householdId }),
    parts: ({ exemptionYearId }) => this.readYear(exemptionYearId),
    listUrl: '/exemption',
  });

  /** The year of the order as it was read last, here or in a sheet. */
  protected readonly year = computed(() => {
    const id = this.page.record()?.exemptionYearId;
    return id === undefined ? null : this.exemption.year(id);
  });
  protected readonly order = computed(() => {
    const record = this.page.record();
    return this.year()?.orders.find(({ id }) => id === record?.id) ?? record;
  });
  /** Why the page is missing or may not be up to date. */
  protected readonly problem = computed(() => {
    const id = this.page.record()?.exemptionYearId;
    return this.page.error() ?? (id === undefined ? null : this.exemption.yearError(id));
  });
  protected readonly skeleton = delayedLoading(
    computed(() => this.year() === null && this.problem() === null),
  );

  protected readonly bank = computed(() => {
    const order = this.order();
    return order && accountBank(order);
  });
  protected readonly names = computed(() =>
    (this.year()?.holder.persons ?? []).map(({ name }) => name).join(' & '),
  );
  protected readonly badge = computed(() => {
    const order = this.order();
    return order && orderBadge(order);
  });
  /** Rounded down: 100 % only when the whole order is used. */
  protected readonly share = computed(() => {
    const { usedCents, amountCents } = this.order() ?? { usedCents: 0, amountCents: 1 };
    return this.format.percent(exemptionUsedPercent(usedCents, amountCents) / 100);
  });
  protected readonly filter = computed(() => ({ orderId: [this.page.record()?.id ?? ''] }), {
    equal: (a, b) => a.orderId[0] === b.orderId[0],
  });
  /** From October on there can be orders for the next year, which has no day for a usage yet. */
  protected readonly started = computed(() => {
    const year = this.year();
    return year !== null && usageDays(year.taxYear, this.now()) !== null;
  });

  protected readonly menuItems = computed<PnMenuItem[]>(() => {
    this.language.lang();
    // B12 works out what is free from the lists.
    if (!this.canChange() || !this.year() || !this.exemption.years()) return [];
    const text = (key: string) => this.transloco.translate<string>(key);
    return [
      {
        label: text('exemption.orderForm.edit'),
        icon: 'edit',
        disabled: !this.online(),
        onSelect: () => void this.edit(),
      },
      ...(this.started()
        ? [
            {
              label: text('exemption.usageForm.add'),
              icon: 'plus' as const,
              disabled: !this.online(),
              onSelect: () => void this.openUsage(),
            },
          ]
        : []),
      ...((this.order()?.usedCents ?? 0) > 0
        ? [
            {
              label: text('exemption.allUsages'),
              icon: 'filter' as const,
              onSelect: () => this.openAll(),
            },
          ]
        : []),
    ];
  });
  /** A sheet is open, which says itself when the order is gone. */
  private readonly editing = signal(false);

  constructor() {
    readAgain(() => void this.exemption.load());
    leaveWhenHidden();
    effect(() => {
      if (this.households.activeId() && this.exemption.available()) {
        untracked(() => void this.exemption.load());
      }
    });
    // Deleted elsewhere, as the year read last says: the API answers what is left.
    effect(() => {
      const record = this.page.record();
      const orders = this.year()?.orders;
      if (!record || !orders || this.editing()) return;
      if (!orders.some(({ id }) => id === record.id)) untracked(() => this.load());
    });
  }

  private async readYear(id: string): Promise<ExemptionYearDetail> {
    await this.exemption.loadYear(id);
    const year = this.exemption.year(id);
    if (year) return year;
    // The household does not show it (any more).
    throw this.exemption.yearError(id) ?? new ApiError(404, ErrorCode.NOT_FOUND);
  }

  protected load(): void {
    void this.page.load();
  }

  protected async retry(): Promise<void> {
    await this.page.load();
    // “Retry” had the focus and is gone.
    this.focus.keep();
  }

  /** B12 in edit mode; after the delete there is nothing left to show here. */
  private async edit(): Promise<void> {
    const order = this.order();
    const year = this.year();
    if (!order || !year) return;
    const { holder, taxYear } = year;
    const url = this.yearUrl();
    this.editing.set(true);
    const result = await this.actions.openOrder({ persons: holder.persons, taxYear, order });
    if (result === 'deleted' && this.page.shows(order)) {
      await this.link.leave(url);
      return this.focus.keep();
    }
    this.editing.set(false);
  }

  /** B13, or B14 with a usage. */
  protected async openUsage(usage?: ExemptionUsageInfo): Promise<void> {
    const order = this.order();
    const year = this.year();
    if (!order || !year) return;
    this.editing.set(true);
    await this.actions.openUsage({ year, orderId: order.id, usage });
    this.editing.set(false);
  }

  /** S12 with the usages of this order. */
  private openAll(): void {
    const year = this.year();
    if (year) void this.link.openUsages(year, this.order()?.id);
  }

  /** Where the user came from; after a direct visit the year and the holder of the order. */
  protected leave(): void {
    void this.link.leave(this.yearUrl());
  }

  private yearUrl(): string {
    const year = this.year();
    if (!year) return '/exemption';
    return exemptionUrl(year.taxYear, year.holder.id);
  }
}
