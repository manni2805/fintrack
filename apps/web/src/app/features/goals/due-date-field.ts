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
  calendarDateIn,
  isCalendarDate,
  nextRepeatDate,
} from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnChip } from '@manni2805/pane/chip';
import { PnDateField } from '@manni2805/pane/date-field';
import { PnFieldGroup } from '@manni2805/pane/field-group';
import { CLOCK } from '../../core/clock';
import { FormatService } from '../../core/format/format.service';

/** The chips with a number of calendar months from today. */
const MONTHS = [3, 6, 12] as const;
type Choice = (typeof MONTHS)[number] | 'date' | 'none';

/**
 * The target date of a savings goal (B01, B02): in 3, 6 or 12 months, a chosen date or none. Pane's
 * chips toggle on their own, so this field keeps exactly one of them selected.
 *
 * The value is `YYYY-MM-DD`, `null` for no target date, or `undefined` while a date is to be chosen
 * and there is no valid one yet.
 */
@Component({
  selector: 'ft-due-date-field',
  imports: [PnChip, PnDateField, PnFieldGroup, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ft-stack' },
  template: `
    <ng-container *transloco="let t">
      <pn-field-group
        [label]="t('goal.field.targetDate')"
        [hint]="hint()"
        [error]="groupError()"
        [attr.data-invalid]="groupError() ? '' : null"
      >
        <div class="ft-chips">
          @for (months of monthChoices; track months) {
            <pn-chip
              #chip
              [selected]="choice() === months"
              (selectedChange)="choose(months, chip)"
              >{{ t('goal.inMonths', { n: months }) }}</pn-chip
            >
          }
          <pn-chip
            #dateChip
            [selected]="choice() === 'date'"
            (selectedChange)="choose('date', dateChip)"
            >{{ t('goal.chooseDate') }}</pn-chip
          >
          <pn-chip
            #noneChip
            [selected]="choice() === 'none'"
            (selectedChange)="choose('none', noneChip)"
            >{{ t('goal.noTargetDate') }}</pn-chip
          >
        </div>
      </pn-field-group>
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
  protected readonly monthChoices = MONTHS;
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
  protected readonly groupError = computed(() =>
    this.choice() === 'date' ? undefined : this.error(),
  );

  ngOnInit(): void {
    const value = this.value();
    if (!value) return;
    this.choice.set('date');
    this.date.set(value);
  }

  protected choose(choice: Choice, chip: PnChip): void {
    chip.selected.set(true);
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
    const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
    const today = calendarDateIn(timeZone, this.now());
    return nextRepeatDate(today, { type: 'custom', every: months, unit: 'month' }, today) ?? '';
  }
}
