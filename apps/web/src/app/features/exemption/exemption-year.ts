import {
  ChangeDetectionStrategy,
  Component,
  booleanAttribute,
  computed,
  inject,
  input,
  output,
} from '@angular/core';
import {
  type ExemptionOrderInfo,
  type ExemptionSection,
  type ExemptionYearDetail,
  exemptionUsedPercent,
} from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnAmount } from '@manni2805/pane/amount';
import { PnAvatar } from '@manni2805/pane/avatar';
import { PnBadge } from '@manni2805/pane/badge';
import { PnButton } from '@manni2805/pane/button';
import { PnCard } from '@manni2805/pane/card';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PnSectionHeader } from '@manni2805/pane/section-header';
import { type PnShareBarPart, PnShareBar } from '@manni2805/pane/share-bar';
import { PnStat } from '@manni2805/pane/stat';
import { PnStatGroup } from '@manni2805/pane/stat-group';
import { bankInitials } from '../../building-blocks/bank-logo/bank-logo';
import { BanksService } from '../../core/banks/banks.service';
import { FormatService } from '../../core/format/format.service';
import { Connectivity } from '../../core/network/connectivity';
import { LanguageService } from '../../i18n/language.service';
import { accountBank } from '../accounts/account-view';
import { orderBadge } from './order-badge';

/**
 * The sections of S09 for a year with orders: how the allowance is distributed among the banks, how
 * much of it is used, and the orders. The user can switch each of them off (B23). The sums are those
 * of the API.
 */
@Component({
  selector: 'ft-exemption-year',
  imports: [
    PnAmount,
    PnAvatar,
    PnBadge,
    PnButton,
    PnCard,
    PnList,
    PnListRow,
    PnSectionHeader,
    PnShareBar,
    PnStat,
    PnStatGroup,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      @let shown = year();
      @let allowance = format.money(shown.allowanceCents);
      @if (visible().distribution) {
        <section>
          <pn-section-header [title]="t('exemption.distribution')" />
          <pn-card class="ft-exemption-card">
            <div>
              <pn-amount class="t-numeral" [value]="format.money(shown.distributedCents)" />
              <p class="t-footnote ft-muted">
                {{ t('exemption.distributedOf', { amount: allowance }) }}
              </p>
            </div>
            <pn-share-bar
              [label]="t('exemption.distributionOf', { year: shown.taxYear })"
              [parts]="parts()"
              [format]="money"
            />
          </pn-card>
        </section>
      }
      @if (visible().usage) {
        <section>
          <pn-section-header
            [title]="t('exemption.usage')"
            [showAll]="shown.usedCents > 0 ? t('exemption.usages') : undefined"
            (showAllClick)="openUsages.emit()"
          />
          <pn-stat-group>
            <pn-stat
              [label]="t('exemption.used')"
              [hint]="t('exemption.ofAmount', { amount: allowance })"
            >
              <span pnValue>{{ format.money(shown.usedCents) }}</span>
            </pn-stat>
            <pn-stat [label]="t('exemption.remaining')" [hint]="t('exemption.ofAllowance')">
              <span pnValue>{{ format.money(shown.allowanceCents - shown.usedCents) }}</span>
            </pn-stat>
            <pn-stat [label]="t('exemption.share')" [hint]="t('exemption.ofAllowance')">
              <span pnValue>{{ share() }}</span>
            </pn-stat>
          </pn-stat-group>
        </section>
      }
      @if (visible().orders) {
        <section>
          <pn-section-header [title]="t('exemption.orders')">
            @if (!readOnly()) {
              <button
                pnButton
                pnAction
                variant="tinted"
                size="sm"
                type="button"
                aria-haspopup="dialog"
                [disabled]="!online()"
                (click)="addOrder.emit()"
              >
                {{ t('exemption.orderForm.add') }}
              </button>
            }
          </pn-section-header>
          <pn-list>
            @for (order of shown.orders; track order.id) {
              @let bank = bankOf(order) ?? '';
              <pn-list-row chevron (click)="openOrder.emit(order)">
                <span pnTitle class="ft-row-title-wrap ft-long-name">{{ bank }}</span>
                <pn-avatar
                  pnIcon
                  shape="square"
                  [initials]="initials(bank)"
                  [src]="logos.logoOf(order.bankKey)"
                />
                <span pnSubtitle class="ft-exemption-order">
                  <span class="ft-exemption-used">{{
                    t('exemption.usedOf', {
                      used: format.money(order.usedCents),
                      amount: format.money(order.amountCents),
                    })
                  }}</span>
                  @if (badge(order); as key) {
                    <pn-badge tone="warning">{{ t(key) }}</pn-badge>
                  }
                </span>
              </pn-list-row>
            }
          </pn-list>
        </section>
      }
    </ng-container>
  `,
})
export class ExemptionYear {
  readonly year = input.required<ExemptionYearDetail>();
  readonly visible = input.required<Readonly<Record<ExemptionSection, boolean>>>();
  /** Without “Add order”: the year is shown in a shared household. */
  readonly readOnly = input(false, { transform: booleanAttribute });
  readonly addOrder = output();
  readonly openOrder = output<ExemptionOrderInfo>();
  readonly openUsages = output();

  protected readonly format = inject(FormatService);
  protected readonly online = inject(Connectivity).online;
  protected readonly bankOf = accountBank;
  protected readonly initials = bankInitials;
  protected readonly logos = inject(BanksService);
  protected readonly badge = orderBadge;
  private readonly transloco = inject(TranslocoService);
  private readonly language = inject(LanguageService);

  /** Read by the share bar, which follows a language switch by itself. */
  protected readonly money = (cents: number): string => this.format.money(cents);
  protected readonly parts = computed<PnShareBarPart[]>(() => {
    this.language.lang();
    const { orders, allowanceCents, distributedCents } = this.year();
    const free = allowanceCents - distributedCents;
    return [
      ...orders.map((order) => ({ label: accountBank(order) ?? '', value: order.amountCents })),
      ...(free > 0
        ? [{ label: this.transloco.translate('exemption.stillFree'), value: free, muted: true }]
        : []),
    ];
  });
  /** Rounded down: 100 % only when the whole allowance is used. */
  protected readonly share = computed(() => {
    const { usedCents, allowanceCents } = this.year();
    return this.format.percent(exemptionUsedPercent(usedCents, allowanceCents) / 100);
  });
}
