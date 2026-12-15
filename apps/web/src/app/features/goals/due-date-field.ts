import {
  ChangeDetectionStrategy,
  Component,
  type OnInit,
  computed,
  inject,
  input,
  model,
  signal,
} from '@angular/core';
import {
  MAX_CALENDAR_DATE,
  MIN_CALENDAR_DATE,
  isCalendarDate,
  nextRepeatDate,
} from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnDateField } from '@manni2805/pane/date-field';
import { ChoiceChips } from '../../building-blocks/choice-chips/choice-chips';
import { CLOCK } from '../../core/clock';
import { deviceDay } from '../../core/device-day';
import { FormatService } from '../../core/format/format.service';

/** A number of calendar months from today, a chosen date or none. */
type Choice = 3 | 6 | 12 | 'date' | 'none';

/**
 * The target date of a savings goal (B01, B02): in 3, 6 or 12 months, a chosen date or none.
 *
 * The value is `YYYY-MM-DD`, `null` for no target date, or `undefined` while a date is to be chosen
 * and there is no valid one yet.
 */
@Component({
  selector: 'ft-due-date-field',
  imports: [ChoiceChips, PnDateField, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ft-stack' },
  template: `
    <ng-container *transloco="let t">
      <ft-choice-chips
        [label]="t('goal.field.targetDate')"
        [options]="[
          { value: 3, label: t('goal.inMonths', { n: 3 }) },
          { value: 6, label: t('goal.inMonths', { n: 6 }) },
          { value: 12, label: t('goal.inMonths', { n: 12 }) },
          { value: 'date', label: t('goal.chooseDate') },
          { value: 'none', label: t('goal.noTargetDate') },
        ]"
        [hint]="hint()"
        [error]="choice() === 'date' ? undefined : error()"
        [value]="choice()"
        (valueChange)="choose($event)"
      />
      @if (choice() === 'date') {
        <pn-date-field
          name="dueDate"
          [label]="t('goal.field.dueOn')"
          [min]="min"
          [max]="max"
          [error]="error()"
          [value]="date()"
          (valueChange)="type($event)"
        />
      }
    </ng-container>
  `,
})
export class DueDateField implements OnInit {
  readonly value = model<string | null | undefined>(null);
  /** An error of the form; it replaces the hint. */
  readonly error = input<string>();

  private readonly now = inject(CLOCK);
  private readonly format = inject(FormatService);
  protected readonly min = MIN_CALENDAR_DATE;
  protected readonly max = MAX_CALENDAR_DATE;

  protected readonly choice = signal<Choice>('none');
  /** The text of the date field; the browser also reports years that are still being typed. */
  protected readonly date = signal('');
  /** The day behind “3 months”; a chosen date already shows in its field. */
  protected readonly hint = computed(() => {
    const value = this.value();
    return value && this.choice() !== 'date' ? this.format.date(value) : undefined;
  });

  ngOnInit(): void {
    const value = this.value();
    if (!value) return;
    this.choice.set('date');
    this.date.set(value);
  }

  protected choose(choice: Choice): void {
    this.choice.set(choice);
    if (choice === 'none') this.value.set(null);
    else if (choice === 'date') this.type(this.date());
    else this.type(this.inMonths(choice));
  }

  protected type(date: string): void {
    this.date.set(date);
    this.value.set(isCalendarDate(date) ? date : undefined);
  }

  /** The same day `months` later, or the last one of a shorter month, on the calendar of the device. */
  private inMonths(months: number): string {
    const today = deviceDay(this.now());
    return nextRepeatDate(today, { type: 'custom', every: months, unit: 'month' }, today) ?? '';
  }
}
