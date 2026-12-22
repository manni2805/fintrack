import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  output,
} from '@angular/core';
import type { BookingInfo } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { FormatService } from '../../core/format/format.service';
import { HouseholdDay } from '../../core/households/household-day';

/**
 * The bookings of S03, S04, S07 and S08 as a `pn-list`, one row each, in the given order. A row opens
 * the booking (`open`), which the page does.
 *
 * - On the pages of one goal (S03, S04) the title says what was booked: “Savings rate”, “Deposit” or
 *   “Withdrawal”.
 * - With `goalNames` (S07, S08) the title is the savings goal, and the line below it also says what was
 *   booked. A goal that is missing there is left out, never shown as an id.
 */
@Component({
  selector: 'ft-booking-rows',
  imports: [PnList, PnListRow, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ft-booking-rows' },
  template: `
    <pn-list [footer]="footer()" *transloco="let t">
      @for (booking of bookings(); track booking.id) {
        @let type = t(booking.type === 'in' ? 'transaction.deposit' : 'transaction.withdrawal');
        @let date = format.relativeDay(booking.bookingDate, day.today());
        @let goal = goalNames()?.get(booking.goalId);
        @let fromRate = booking.source === 'rate';
        <pn-list-row
          chevron
          [icon]="booking.type === 'in' ? 'arrow-down-left' : 'arrow-up-right'"
          [title]="goal ?? (fromRate ? t('rate.name') : type)"
          [subtitle]="
            goal && fromRate
              ? t('transaction.lineRate', { date, type })
              : goal || fromRate
                ? t('transaction.line', { date, type })
                : date
          "
          (click)="open.emit(booking.id)"
        >
          <span pnValue>{{ format.signedMoney(booking.amountCents, booking.type) }}</span>
        </pn-list-row>
      }
    </pn-list>
  `,
})
export class BookingRows {
  readonly bookings = input.required<readonly BookingInfo[]>();
  /** Names by the id of the goal, where a list has the bookings of several. */
  readonly goalNames = input<ReadonlyMap<string, string> | null>(null);
  /** The sentence below the rows, e.g. that there are none. */
  readonly footer = input<string>();
  /** The id of the booking. */
  readonly open = output<string>();

  protected readonly format = inject(FormatService);
  protected readonly day = inject(HouseholdDay);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  /** Gives the row of a booking the focus; `false` when it is not there. */
  focus(id: string): boolean {
    const index = this.bookings().findIndex((booking) => booking.id === id);
    const row = this.host.querySelectorAll<HTMLButtonElement>('button.pn-row')[index];
    row?.focus();
    return row !== undefined;
  }
}
