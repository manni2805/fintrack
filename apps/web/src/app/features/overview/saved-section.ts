import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { OverviewSavedMonth } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnCard } from '@manni2805/pane/card';
import { PnLineChart } from '@manni2805/pane/line-chart';
import { PnSectionHeader } from '@manni2805/pane/section-header';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { FormatService } from '../../core/format/format.service';

/**
 * S01, “Saved over time”: what was saved in all savings goals at the end of each of the last months.
 * An amount can be below zero, when a withdrawal is dated before its deposit; the axis of the line
 * chart then goes below zero too, so there is no area under the line.
 *
 * The code of the chart is loaded only when this section is shown and there is something to draw.
 * Its room is free from the start, so that nothing moves.
 */
@Component({
  selector: 'ft-saved-section',
  imports: [PnCard, PnLineChart, PnSectionHeader, PnSkeleton, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section *transloco="let t">
      <pn-section-header [title]="t('overview.savedOverTime')" />
      @if (empty()) {
        <p class="t-body ft-section-hint">{{ t('overview.noData') }}</p>
      } @else {
        <pn-card>
          <div class="ft-chart-room" [style.height.px]="height">
            @defer (on immediate) {
              <pn-line-chart
                [categories]="names()"
                [series]="[{ name: t('goal.saved'), values: values() }]"
                [label]="t('overview.savedChart', { n: names().length })"
                [format]="money"
                [height]="height"
              />
            } @loading (after 1s; minimum 500ms) {
              <pn-skeleton variant="block" [height]="height" />
            } @error {
              <p class="t-body ft-section-hint">{{ t('overview.chartFailed') }}</p>
            }
          </div>
        </pn-card>
      }
    </section>
  `,
})
export class SavedSection {
  private readonly format = inject(FormatService);

  /** The months as the API answers them, the oldest first. */
  readonly months = input.required<readonly OverviewSavedMonth[]>();

  protected readonly height = 220;
  protected readonly money = (cents: number): string => this.format.money(cents);
  protected readonly names = computed(() => {
    const latest = this.months().at(-1)?.month ?? '';
    return this.months().map(({ month }) => this.format.shortMonth(month, latest));
  });
  protected readonly values = computed(() => this.months().map(({ totalCents }) => totalCents));
  protected readonly empty = computed(() => this.values().every((cents) => cents === 0));
}
