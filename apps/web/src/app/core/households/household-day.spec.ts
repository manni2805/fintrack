import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { CLOCK } from '../clock';
import { HouseholdDay } from './household-day';
import { HouseholdsService } from './households.service';

describe('HouseholdDay', () => {
  function dayAt(now: string, timeZone?: string) {
    const active = signal(timeZone === undefined ? null : { timeZone });
    TestBed.configureTestingModule({
      providers: [
        { provide: CLOCK, useValue: () => new Date(now) },
        { provide: HouseholdsService, useValue: { active } },
      ],
    });
    return { day: TestBed.inject(HouseholdDay), active };
  }

  it.each([
    ['Asia/Tokyo', '2026-12-15'],
    ['Europe/Berlin', '2026-12-14'],
    ['Pacific/Honolulu', '2026-12-14'],
  ])('is the day in %s', (timeZone, today) => {
    expect(dayAt('2026-12-14T18:00:00Z', timeZone).day.today()).toBe(today);
  });

  it('follows the household when its time zone changes', () => {
    const { day, active } = dayAt('2026-12-14T18:00:00Z', 'Europe/Berlin');
    active.set({ timeZone: 'Asia/Tokyo' });
    expect(day.today()).toBe('2026-12-15');
  });

  it.each([undefined, 'Mars/Olympus_Mons'])('counts as Berlin when it is %s', (timeZone) => {
    const { day } = dayAt('2026-12-14T23:30:00Z', timeZone);
    expect(day.timeZone()).toBe('Europe/Berlin');
    expect(day.today()).toBe('2026-12-15');
  });

  it('goes back by calendar days, also over a night when the clocks change', () => {
    const { day } = dayAt('2026-10-25T23:30:00Z', 'Europe/Berlin');
    expect([0, 1, 2].map((days) => day.today(days))).toEqual([
      '2026-10-26',
      '2026-10-25',
      '2026-10-24',
    ]);
    TestBed.resetTestingModule();
    expect(dayAt('2027-01-01T12:00:00Z', 'Europe/Berlin').day.today(2)).toBe('2026-12-30');
  });
});
