import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnAmount } from '@manni2805/pane/amount';
import { PnCard } from '@manni2805/pane/card';
import { PnIcon } from '@manni2805/pane/icon';
import { PnProgressRing } from '@manni2805/pane/progress-ring';
import { FormatService } from '../../core/format/format.service';
import { GoalFormat, type GoalView } from './goal-view';

/** Width of the half ring; fits a 320 px phone with page margin and card padding. */
const RING_SIZE = 200;

/**
 * The head of a savings goal's detail page (S03): the goal tile, "Cycle n" for a repeating goal,
 * a half `pn-progress-ring` with the percent in its centre, "€0.00" and the target under the ends
 * of the arc (part of the card, not of the ring), then "Saved" and "Still missing". Composed of
 * Pane's `Card`, `Icon`, `ProgressRing` and `Amount`.
 *
 * ```html
 * <ft-goal-header-card [goal]="goal()" [cycle]="goal().repeats ? goal().cycle : null" />
 * ```
 */
@Component({
  selector: 'ft-goal-header-card',
  imports: [PnCard, PnIcon, PnProgressRing, PnAmount, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <pn-card class="ft-goal-header" *transloco="let t">
      @let view = goal();
      @let text = texts();
      <div class="ft-goal-header-top">
        <span class="ft-goal-icon"><pn-icon [name]="view.icon" [size]="20" /></span>
        @if (cycle(); as n) {
          <span class="ft-goal-header-cycle t-subhead">{{ t('goal.cycle', { n }) }}</span>
        }
      </div>
      <div class="ft-goal-header-arc">
        <pn-progress-ring
          shape="half"
          [size]="ringSize"
          [label]="t('goal.progressLabel', { name: view.name })"
          [value]="text.share"
        >
          <span class="t-numeral">{{ text.percent }}</span>
        </pn-progress-ring>
        <p class="ft-goal-header-ends t-footnote">
          <span>{{ zero() }}</span>
          <span>{{ text.target }}</span>
        </p>
      </div>
      <dl class="ft-goal-header-figures">
        <div>
          <dt class="t-subhead">{{ t('goal.saved') }}</dt>
          <dd>
            <pn-amount>{{ text.saved }}</pn-amount>
          </dd>
        </div>
        <div>
          <dt class="t-subhead">{{ t('goal.stillMissing') }}</dt>
          <dd class="t-headline">{{ missing() }}</dd>
        </div>
      </dl>
    </pn-card>
  `,
})
export class GoalHeaderCard {
  readonly goal = input.required<GoalView>();
  /** The cycle of a repeating goal ("Cycle 3"); `null` for a goal that does not repeat. */
  readonly cycle = input<number | null>(null);

  protected readonly ringSize = RING_SIZE;
  private readonly format = inject(FormatService);
  private readonly goalFormat = inject(GoalFormat);

  protected readonly texts = computed(() => this.goalFormat.texts(this.goal()));
  protected readonly zero = computed(() => this.format.money(0));
  protected readonly missing = computed(() => {
    const { savedCents, targetCents } = this.goal();
    return this.format.money(Math.max(targetCents - savedCents, 0));
  });
}
