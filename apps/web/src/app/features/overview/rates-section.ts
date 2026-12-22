import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import type { OverviewRates } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PnSectionHeader } from '@manni2805/pane/section-header';
import { PnStat } from '@manni2805/pane/stat';
import { PnStatGroup } from '@manni2805/pane/stat-group';
import { FormatService } from '../../core/format/format.service';

/**
 * S01, “Savings rates per month”: what the active savings rates put aside in an average month, in
 * total and for each savings goal. The total comes from the API, which rounds it once: it can differ
 * by some cents from the sum of the rows.
 */
@Component({
  selector: 'ft-rates-section',
  imports: [PnList, PnListRow, PnSectionHeader, PnStat, PnStatGroup, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section *transloco="let t">
      <pn-section-header [title]="t('overview.ratesPerMonth')" />
      @if (rates().goals.length > 0) {
        <div class="ft-stack">
          <pn-stat-group>
            <pn-stat [label]="t('overview.ratesTotal')" [hint]="t('overview.ratesHint')">
              <span pnValue>{{ format.money(rates().totalCents) }}</span>
            </pn-stat>
          </pn-stat-group>
          <pn-list>
            @for (goal of rates().goals; track goal.goalId) {
              <pn-list-row [title]="goal.goalName" chevron (click)="open.emit(goal.goalId)">
                <span pnValue>{{ format.money(goal.monthlyCents) }}</span>
              </pn-list-row>
            }
          </pn-list>
        </div>
      } @else {
        <p class="t-body ft-section-hint">{{ t('overview.noData') }}</p>
      }
    </section>
  `,
})
export class RatesSection {
  protected readonly format = inject(FormatService);

  readonly rates = input.required<OverviewRates>();
  /** The id of the savings goal whose row was activated. */
  readonly open = output<string>();
}
