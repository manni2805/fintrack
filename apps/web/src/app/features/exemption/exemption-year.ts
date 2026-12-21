import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { type ExemptionYearDetail, exemptionUsedPercent } from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnAmount } from '@manni2805/pane/amount';
import { PnCard } from '@manni2805/pane/card';
import { PnSectionHeader } from '@manni2805/pane/section-header';
import { type PnShareBarPart, PnShareBar } from '@manni2805/pane/share-bar';
import { PnStat } from '@manni2805/pane/stat';
import { PnStatGroup } from '@manni2805/pane/stat-group';
import { FormatService } from '../../core/format/format.service';
import { LanguageService } from '../../i18n/language.service';
import { accountBank } from '../accounts/account-view';

/**
 * The sections of S09 for a year with orders: how the allowance is distributed among the banks and
 * how much of it is used. The sums are those of the API.
 */
@Component({
  selector: 'ft-exemption-year',
  imports: [PnAmount, PnCard, PnSectionHeader, PnShareBar, PnStat, PnStatGroup, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      @let shown = year();
      @let allowance = format.money(shown.allowanceCents);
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
      <section>
        <pn-section-header [title]="t('exemption.usage')" />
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
    </ng-container>
  `,
})
export class ExemptionYear {
  readonly year = input.required<ExemptionYearDetail>();

  protected readonly format = inject(FormatService);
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
