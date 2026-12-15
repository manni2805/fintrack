import {
  ChangeDetectionStrategy,
  Component,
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
import { CLOCK } from '../../core/clock';
import { deviceDay } from '../../core/device-day';

/** A number of days before today, or a chosen date. */
type Choice = 0 | 1 | 2 | 'date';

/**
 * The date of a booking (B03, B04): today, one of the two days before or a chosen one, on the
 * calendar of the device. The value is `YYYY-MM-DD`, or `undefined` while a date is to be chosen and
 * there is none from 2000 up to today yet. It starts with “Today”, so give it `deviceDay(now)`.
 */
@Component({
  selector: 'ft-booking-date-field',
  imports: [ChoiceChips, PnDateField, TranslocoDirective],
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
          [max]="today()"
          [error]="error()"
          [value]="date()"
          (valueChange)="type($event)"
        />
      }
    </ng-container>
  `,
})
export class BookingDateField {
  readonly value = model<string>();
  readonly error = input<string>();

  private readonly now = inject(CLOCK);
  protected readonly min = MIN_CALENDAR_DATE;
  protected readonly choice = signal<Choice>(0);
  /** The text of the date field; the browser also reports years that are still being typed. */
  protected readonly date = signal('');
  /** Read again with every choice: the sheet can be open past midnight. */
  protected readonly today = computed(() => {
    this.choice();
    return deviceDay(this.now());
  });

  protected choose(choice: Choice): void {
    this.choice.set(choice);
    if (choice === 'date') this.type(this.date());
    else this.value.set(deviceDay(this.now(), choice));
  }

  protected type(date: string): void {
    this.date.set(date);
    this.value.set(isCalendarDate(date) && date <= this.today() ? date : undefined);
  }
}
