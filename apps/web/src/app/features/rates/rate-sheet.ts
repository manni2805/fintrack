import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import type { GoalInfo, RateInfo, RateWriteResponse } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnSheetComponent } from '@manni2805/pane/sheet';
import { GoalsService } from '../../core/goals/goals.service';
import { FormSheet } from '../household/form-sheet';
import { HouseholdFeedback } from '../household/household-feedback';
import { RateForm, type RateStart } from './rate-form';

/**
 * B06 and B07 · Add, edit and end a savings rate, on the page of a savings goal (S03): put it into
 * the page and call `add()` or `edit()`. It says in a toast how that ended, except when a deposit
 * booked at once reached the goal: then the page congratulates (B08).
 */
@Component({
  selector: 'ft-rate-sheet',
  imports: [PnSheetComponent, RateForm, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <pn-sheet
      *transloco="let t"
      [title]="t(editing() ? 'rate.edit' : 'rate.add')"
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

  protected readonly editing = computed(() => this.forms.starts()[0]?.rate !== undefined);

  /** Opens an empty form, or the one whose rate is still on its way. */
  add(): void {
    this.forms.start({ goal: this.goal() });
  }

  /** Opens the form with an active rate of the goal. */
  edit(rate: RateInfo): void {
    this.forms.start({ goal: this.goal(), rate });
  }

  protected onSaved(answer: RateWriteResponse): void {
    this.forms.done();
    this.saved.emit(answer);
    if (answer.events.some(({ type }) => type === 'goalReached')) return;
    const ended = answer.rate.status === 'ended';
    if (this.editing()) this.feedback.done(ended ? 'rate.endNow.done' : 'rate.updated');
    else this.feedback.done(ended ? 'rate.savedEnded' : 'rate.added');
  }

  protected onFailed(error: unknown): void {
    const gone = this.forms.failed(error, this.editing() ? 'rate.gone' : 'goal.gone');
    if (gone) void this.goals.load();
  }
}
