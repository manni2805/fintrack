import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PnProgressBar } from '@manni2805/pane/progress-bar';
import { GoalFormat, type GoalView } from './goal-view';

/**
 * The goal rows of S01 ("Goals coming due"): a Pane `List` with one `ListRow` per goal – icon,
 * name, date and "n days left", a progress bar with its label and "€495.00 of €540.00" in the
 * subtitle, the percent as the value, and a chevron, because the row opens the goal (S03).
 *
 * Pane has no list row with a progress bar (Pane candidate "progress bar inside a list row");
 * this block composes it from `pn-list-row` slots instead of building a row of its own.
 *
 * ```html
 * <ft-goal-list [goals]="dueGoals()" (open)="openGoal($event)" />
 * ```
 */
@Component({
  selector: 'ft-goal-list',
  imports: [PnList, PnListRow, PnProgressBar, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <pn-list *transloco="let t">
      @for (row of rows(); track row.goal.id) {
        <pn-list-row
          [title]="row.goal.name"
          [icon]="row.goal.icon"
          chevron
          (click)="open.emit(row.goal.id)"
        >
          <span pnSubtitle class="ft-goal-row-sub">
            <span class="ft-goal-due">{{
              row.texts.due ? t('goal.dueLine', row.texts.due) : t('goal.noTargetDate')
            }}</span>
            <pn-progress-bar
              class="ft-goal-row-bar"
              [label]="t('goal.progressLabel', { name: row.goal.name })"
              [value]="row.texts.share"
            />
            <span class="ft-goal-amounts">{{
              t('goal.amountOfTarget', { saved: row.texts.saved, target: row.texts.target })
            }}</span>
          </span>
          <span pnValue>{{ row.texts.percent }}</span>
        </pn-list-row>
      }
    </pn-list>
  `,
})
export class GoalList {
  readonly goals = input.required<readonly GoalView[]>();
  /** Emits the id of the goal whose row is activated. */
  readonly open = output<string>();

  private readonly goalFormat = inject(GoalFormat);
  protected readonly rows = computed(() =>
    this.goals().map((goal) => ({ goal, texts: this.goalFormat.texts(goal) })),
  );
}
