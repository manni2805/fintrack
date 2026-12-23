import { Component, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { BookingInfo } from '@fintrack/shared';
import { GOAL_ID, NOW, bookingInfo } from '../../../testing/accounts';
import { focused, provideTestApp, textOf } from '../../../testing/test-app';
import { CLOCK } from '../../core/clock';
import { HouseholdDay } from '../../core/households/household-day';
import { LanguageService } from '../../i18n/language.service';
import { BookingRows } from './booking-rows';

@Component({
  imports: [BookingRows],
  template: `<ft-booking-rows
    [bookings]="bookings()"
    [goalNames]="goalNames()"
    (open)="opened.push($event)"
  />`,
})
class Host {
  readonly bookings = signal<BookingInfo[]>([]);
  readonly goalNames = signal<ReadonlyMap<string, string> | null>(null);
  readonly rows = viewChild.required(BookingRows);
  readonly opened: string[] = [];
}

describe('ft-booking-rows', () => {
  async function render(bookings: BookingInfo[], goalNames: Map<string, string> | null = null) {
    TestBed.configureTestingModule({
      providers: [...provideTestApp(), { provide: CLOCK, useValue: () => NOW }],
    });
    TestBed.inject(LanguageService).useAccountLanguage('en');
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.bookings.set(bookings);
    fixture.componentInstance.goalNames.set(goalNames);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const rows = [...root.querySelectorAll('pn-list-row')].map((row) =>
      ['.pn-row-title', '.pn-row-sub', '.pn-row-value'].map((part) =>
        textOf(row.querySelector(part)),
      ),
    );
    return { host: fixture.componentInstance, root, rows };
  }

  it('says on the page of a goal what was booked and when', async () => {
    const { rows } = await render([
      bookingInfo({ id: 'b1', bookingDate: '2026-12-14' }),
      bookingInfo({ id: 'b2', type: 'out', amountCents: 4_500 }),
      bookingInfo({ id: 'b3', source: 'rate' }),
    ]);
    expect(rows).toEqual([
      ['Deposit', 'Yesterday', '+ €10.00'],
      ['Withdrawal', '26 November', '− €45.00'],
      ['Savings rate', '26 November · Deposit', '+ €10.00'],
    ]);
  });

  it('counts Today and Yesterday on the calendar of the household', async () => {
    TestBed.overrideProvider(HouseholdDay, { useValue: { today: () => '2026-12-16' } });
    const { rows } = await render([
      bookingInfo({ id: 'b1', bookingDate: '2026-12-16' }),
      bookingInfo({ id: 'b2', bookingDate: '2026-12-15' }),
    ]);
    expect(rows.map(([, day]) => day)).toEqual(['Today', 'Yesterday']);
  });

  it('names the goal where a list has the bookings of several', async () => {
    const { rows } = await render(
      [
        bookingInfo({ id: 'b1', bookingDate: '2026-12-14' }),
        bookingInfo({ id: 'b2', source: 'rate' }),
        bookingInfo({ id: 'b3', goalId: 'new' }),
      ],
      new Map([[GOAL_ID, 'Urlaub Portugal']]),
    );
    expect(rows).toEqual([
      ['Urlaub Portugal', 'Yesterday · Deposit', '+ €10.00'],
      ['Urlaub Portugal', '26 November · Savings rate · Deposit', '+ €10.00'],
      // A goal the app does not know yet.
      ['Deposit', '26 November', '+ €10.00'],
    ]);
  });

  it('opens a booking, and gives one the focus', async () => {
    const { host, root } = await render([bookingInfo({ id: 'b1' }), bookingInfo({ id: 'b2' })]);
    root.querySelectorAll<HTMLButtonElement>('button')[1]?.click();
    expect(host.opened).toEqual(['b2']);

    document.body.append(root);
    expect(host.rows().focus('b2')).toBe(true);
    expect(document.activeElement).toBe(root.querySelectorAll('button')[1]);
    expect(focused()).toContain('26 November');
    expect(host.rows().focus('gone')).toBe(false);
    root.remove();
  });
});
