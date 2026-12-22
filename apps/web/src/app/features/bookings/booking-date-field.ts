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
import { MIN_CALENDAR_DATE, isCalendarDate } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnDateField } from '@manni2805/pane/date-field';
import { ChoiceChips } from '../../building-blocks/choice-chips/choice-chips';
import { HouseholdDayNote } from '../../building-blocks/household-day-note/household-day-note';
import { HouseholdDay } from '../../core/households/household-day';

/** A number of days before today, or a chosen date. */
type Choice = 0 | 1 | 2 | 'date';

/**
 * The date of a booking (B03, B04, B05): today, one of the two days before or a chosen one, on the
 * calendar of the household (ADR 0032). The value is `YYYY-MM-DD`, or `undefined` while a date is to
 * be chosen and there is none from 2000 up to today yet. It starts with the date it is given: today
 * for a new booking, its own date for a saved one. That one can be tomorrow, when it was booked before
 * the household moved to the west, and then stays allowed.
 */
@Component({
  selector: 'ft-booking-date-field',
  imports: [ChoiceChips, HouseholdDayNote, PnDateField, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ft-stack' },
  template: `
    <ng-container *transloco="let t">
      <ft-choice-chips
        [label]="t('transaction.date')"
        [options]="[
          { value: 0, label: t('date.today') },
          { value: 1, label: t('date.yesterday') },
          { value: 2, label: t('date.dayBeforeYesterday') },
          { value: 'date', label: t('transaction.otherDate') },
        ]"
        [error]="choice() === 'date' ? undefined : error()"
        [value]="choice()"
        (valueChange)="choose($event)"
      />
      @if (choice() === 'date') {
        <pn-date-field
          name="bookingDate"
          [label]="t('transaction.bookedOn')"
          [min]="min"
          [max]="max()"
          [error]="error()"
          [value]="date()"
          (valueChange)="type($event)"
        />
      }
      <ft-household-day-note />
    </ng-container>
  `,
})
export class BookingDateField implements OnInit {
  readonly value = model<string>();
  readonly error = input<string>();

  private readonly day = inject(HouseholdDay);
  protected readonly min = MIN_CALENDAR_DATE;
  protected readonly choice = signal<Choice>(0);
  /** The text of the date field; the browser also reports years that are still being typed. */
  protected readonly date = signal('');
  /** The date it started with. */
  private readonly given = signal('');
  /** Read again with every choice: the sheet can be open past midnight. */
  protected readonly max = computed(() => {
    this.choice();
    const today = this.day.today();
    return this.given() > today ? this.given() : today;
  });

  ngOnInit(): void {
    const given = this.value();
    if (given === undefined) return;
    const daysAgo = ([0, 1, 2] as const).find((days) => this.day.today(days) === given);
    this.choice.set(daysAgo ?? 'date');
    if (daysAgo !== undefined) return;
    this.given.set(given);
    this.date.set(given);
  }

  protected choose(choice: Choice): void {
    this.choice.set(choice);
    if (choice === 'date') this.type(this.date());
    else this.value.set(this.day.today(choice));
  }

  protected type(date: string): void {
    this.date.set(date);
    this.value.set(isCalendarDate(date) && date <= this.max() ? date : undefined);
  }
}
