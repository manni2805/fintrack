import { Injectable, computed, inject } from '@angular/core';
import { calendarDateIn, knownTimeZone, todayIn } from '@fintrack/shared';
import { CLOCK } from '../clock';
import { HouseholdsService } from './households.service';

/**
 * The calendar of the active household (ADR 0032): its time zone decides which day is today, for
 * savings rates, transactions and due dates, wherever the device is. A name this browser does not
 * know counts as Europe/Berlin, as on the server.
 */
@Injectable({ providedIn: 'root' })
export class HouseholdDay {
  private readonly households = inject(HouseholdsService);
  private readonly now = inject(CLOCK);

  readonly timeZone = computed(() => knownTimeZone(this.households.active()?.timeZone));

  /** Today in the household as `YYYY-MM-DD`, or some days before it. */
  today(daysAgo = 0): string {
    const [year, month, day] = todayIn(this.timeZone(), this.now()).split('-').map(Number) as [
      number,
      number,
      number,
    ];
    // Days on a calendar, not spans of 24 hours: a night when the clocks change does not matter.
    return calendarDateIn('UTC', new Date(Date.UTC(year, month - 1, day - daysAgo)));
  }
}
