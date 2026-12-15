import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBadge } from '@manni2805/pane/badge';
import { PnCard } from '@manni2805/pane/card';
import { PnIcon } from '@manni2805/pane/icon';
import { PnProgressBar } from '@manni2805/pane/progress-bar';
import { type PnSectionLevel } from '@manni2805/pane/section-header';
import { GoalFormat, type GoalView } from './goal-view';

/**
 * A savings goal as a card (S02): icon, name, due date, progress bar, "€250.00 of €400.00" and
 * the percent, and optionally short facts as neutral badges (repeat, savings rates). Composed of
 * Pane's `Card`, `Icon`, `ProgressBar` and `Badge`.
 *
 * The whole card opens the goal: the name is a button whose click area covers the card, so the
 * card has one accessible name and one tab stop.
 *
 * ```html
 * <ft-goal-card [goal]="goal" [tags]="[t('…yearly'), rates]" (open)="openGoal($event)" />
 * ```
 */
@Component({
  selector: 'ft-goal-card',
  imports: [PnCard, PnIcon, PnProgressBar, PnBadge, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ft-goal-card' },
  template: `
    <pn-card *transloco="let t">
      @let view = goal();
      @let text = texts();
      <div class="ft-goal-card-head">
        <span class="ft-goal-icon"><pn-icon [name]="view.icon" [size]="20" /></span>
        <div class="ft-goal-card-title">
          <div role="heading" [attr.aria-level]="level()" class="t-headline">
            <button type="button" class="ft-goal-card-open" (click)="open.emit(view.id)">
              {{ view.name }}
            </button>
          </div>
          <p class="ft-goal-due t-subhead">
            {{ text.due ? t('goal.dueLine', text.due) : t('goal.noTargetDate') }}
          </p>
        </div>
      </div>
      <pn-progress-bar
        class="ft-goal-card-bar"
        [label]="t('goal.progressLabel', { name: view.name })"
        [value]="text.share"
      />
      <p class="ft-goal-card-numbers t-subhead">
        <span class="ft-goal-amounts">{{
          t('goal.amountOfTarget', { saved: text.saved, target: text.target })
        }}</span>
        <span class="ft-goal-percent">{{ text.percent }}</span>
      </p>
      @if (tags().length) {
        <p class="ft-goal-card-tags">
          @for (tag of tags(); track $index) {
            <pn-badge tone="neutral">{{ tag }}</pn-badge>
          }
        </p>
      }
    </pn-card>
  `,
})
export class GoalCard {
  readonly goal = input.required<GoalView>();
  /** Short facts below the progress, already translated: the repeat ("Yearly") and the savings
   * rates ("€45.00 monthly", "2 savings rates"). */
  readonly tags = input<readonly string[]>([]);
  /** Heading level of the goal name; 2 on S02. */
  readonly level = input<PnSectionLevel>(2);
  /** Emits the id of the goal when the card is activated. */
  readonly open = output<string>();

  private readonly goalFormat = inject(GoalFormat);
  protected readonly texts = computed(() => this.goalFormat.texts(this.goal()));
}
