import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { OverviewDepositMonth } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBarChart } from '@manni2805/pane/bar-chart';
import { PnCard } from '@manni2805/pane/card';
import { PnSectionHeader } from '@manni2805/pane/section-header';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { FormatService } from '../../core/format/format.service';

/**
 * S01, “Deposits per month”: what was paid in and what was taken out in each of the last months, as
 * two charts below each other. Pane stacks several series in one bar and tells them apart by colour,
 * with a total that would add deposits and withdrawals up; with two charts the names say which is
 * which.
 *
 * The code of the chart is loaded only when this section is shown and there is something to draw.
 * Its room is free from the start, so that nothing moves.
 */
@Component({
  selector: 'ft-deposits-section',
  imports: [PnBarChart, PnCard, PnSectionHeader, PnSkeleton, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section *transloco="let t">
      <pn-section-header [title]="t('overview.depositsPerMonth')" />
      @if (empty()) {
        <p class="t-body ft-section-hint">{{ t('overview.noData') }}</p>
      } @else {
        <pn-card>
          <div class="ft-stack">
            @for (chart of charts(); track chart.key) {
              @let name = t('overview.months.' + chart.key);
              <div>
                <h3 class="t-headline ft-chart-title">{{ name }}</h3>
                @if (chart.empty) {
                  <p class="t-body ft-section-hint">
                    {{ t('overview.months.' + chart.key + 'None', { n: names().length }) }}
                  </p>
                } @else {
                  <div class="ft-chart-room" [style.height.px]="height">
                    @defer (on immediate) {
                      <pn-bar-chart
                        [categories]="names()"
                        [series]="[{ name, values: chart.values }]"
                        [label]="t('overview.months.' + chart.key + 'Chart', { n: names().length })"
                        [format]="money"
                        [height]="height"
                      />
                    } @loading (after 1s; minimum 500ms) {
                      <pn-skeleton variant="block" [height]="height" />
                    } @error {
                      <p class="t-body ft-section-hint">{{ t('overview.chartFailed') }}</p>
                    }
                  </div>
                }
              </div>
            }
          </div>
        </pn-card>
      }
    </section>
  `,
})
export class DepositsSection {
  private readonly format = inject(FormatService);

  /** The months as the API answers them, the oldest first. */
  readonly months = input.required<readonly OverviewDepositMonth[]>();

  protected readonly height = 180;
  protected readonly money = (cents: number): string => this.format.money(cents);
  protected readonly names = computed(() => {
    const latest = this.months().at(-1)?.month ?? '';
    return this.months().map(({ month }) => this.format.shortMonth(month, latest));
  });
  protected readonly charts = computed(() =>
    (
      [
        { key: 'deposits', values: this.months().map((month) => month.depositCents) },
        { key: 'withdrawals', values: this.months().map((month) => month.withdrawalCents) },
      ] as const
    ).map((chart) => ({ ...chart, empty: chart.values.every((cents) => cents === 0) })),
  );
  protected readonly empty = computed(() => this.charts().every((chart) => chart.empty));
}
