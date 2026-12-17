import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import type { GoalInfo, RateWriteResponse } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnSheetComponent } from '@manni2805/pane/sheet';
import { GoalsService } from '../../core/goals/goals.service';
import { FormSheet } from '../household/form-sheet';
import { HouseholdFeedback } from '../household/household-feedback';
import { RateForm, type RateStart } from './rate-form';

/**
 * B06 · Add savings rate, on the page of a savings goal (S03): put it into the page and call
 * `add()`. It says in a toast how that ended, except when a deposit booked at once reached the goal:
 * then the page congratulates (B08).
 */
@Component({
  selector: 'ft-rate-sheet',
  imports: [PnSheetComponent, RateForm, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <pn-sheet
      *transloco="let t"
      [title]="t('rate.add')"
      [open]="forms.open()"
      (closed)="forms.close()"
    >
      <!-- A new form for each start, with a new id. -->
      @for (start of forms.starts(); track start) {
        <ft-rate-form [start]="start" (saved)="onSaved($event)" (failed)="onFailed($event)" />
      }
    </pn-sheet>
  `,
})
export class RateSheet {
  readonly goal = input.required<GoalInfo>();
  readonly saved = output<RateWriteResponse>();
  /** The page may no longer show what is stored, e.g. after an answer that got lost. */
  readonly outdated = output();

  private readonly goals = inject(GoalsService);
  private readonly feedback = inject(HouseholdFeedback);
  private readonly form = viewChild(RateForm);
  protected readonly forms = new FormSheet<RateStart>({
    busy: () => this.form()?.busy() ?? false,
    outdated: () => this.outdated.emit(),
  });

  /** Opens an empty form, or the one whose rate is still on its way. */
  add(): void {
    this.forms.start({ goal: this.goal() });
  }

  protected onSaved(answer: RateWriteResponse): void {
    this.forms.done();
    this.saved.emit(answer);
    if (answer.events.some(({ type }) => type === 'goalReached')) return;
    this.feedback.done(answer.rate.status === 'ended' ? 'rate.savedEnded' : 'rate.added');
  }

  protected onFailed(error: unknown): void {
    if (this.forms.failed(error, 'goal.gone')) void this.goals.load();
  }
}
