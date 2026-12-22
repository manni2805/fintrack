import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import {
  type ExemptionYearDetail,
  type ExemptionYearInfo,
  exemptionAllowanceCents,
} from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnAvatar } from '@manni2805/pane/avatar';
import { PnEmptyState } from '@manni2805/pane/empty-state';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PnSectionHeader } from '@manni2805/pane/section-header';
import { bankInitials } from '../../building-blocks/bank-logo/bank-logo';
import { ExemptionService } from '../../core/exemption/exemption.service';
import { FormatService } from '../../core/format/format.service';
import { accountBank } from '../accounts/account-view';
import type { HolderChoice } from './exemption-choice';

/**
 * S09 for a year without orders: what an exemption order is, or, when the year before has orders, that
 * they stay valid, and which they are. The orders of the year before are read by the page.
 */
@Component({
  selector: 'ft-exemption-empty',
  imports: [PnAvatar, PnEmptyState, PnList, PnListRow, PnSectionHeader, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <pn-empty-state
        icon="percent"
        [title]="
          first() ? t('empty.exemption.title') : t('empty.exemption.yearTitle', { year: taxYear() })
        "
      >
        @if (before()) {
          {{ t('empty.exemption.stayValid') }}
        } @else {
          {{ t('empty.exemption.body') }}
          @if (allowance(); as cents) {
            {{
              t('empty.exemption.allowance.' + holder().assessment, {
                year: taxYear(),
                amount: format.money(cents),
              })
            }}
          }
        }
      </pn-empty-state>
      @if (previous(); as year) {
        <section>
          <pn-section-header [title]="t('exemption.ordersFrom', { year: year.taxYear })" />
          <pn-list>
            @for (order of year.orders; track order.id) {
              @let bank = bankOf(order) ?? '';
              <pn-list-row [title]="bank">
                <pn-avatar pnIcon shape="square" [initials]="initials(bank)" />
                <span pnValue>{{ format.money(order.amountCents) }}</span>
              </pn-list-row>
            }
          </pn-list>
        </section>
      }
    </ng-container>
  `,
})
export class ExemptionEmpty {
  readonly holder = input.required<HolderChoice>();
  readonly taxYear = input.required<number>();
  /** The year before, if it has orders. */
  readonly before = input<ExemptionYearInfo | null>(null);
  /** The same with its orders, once they are read. */
  readonly previous = input<ExemptionYearDetail | null>(null);

  private readonly exemption = inject(ExemptionService);
  protected readonly format = inject(FormatService);
  protected readonly bankOf = accountBank;
  protected readonly initials = bankInitials;

  /** Nobody has made an order for this holder in any year. */
  protected readonly first = computed(() =>
    this.holder().years.every(({ orderCount }) => orderCount === 0),
  );
  protected readonly allowance = computed(() =>
    exemptionAllowanceCents(
      this.exemption.allowances() ?? [],
      this.taxYear(),
      this.holder().assessment,
    ),
  );

  constructor() {
    void this.exemption.loadAllowances();
  }
}
