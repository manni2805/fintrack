import { TestBed } from '@angular/core/testing';
import { sharedSummary, withHouseholds } from '../../../testing/households';
import { me, provideTestApp, startSession, textOf } from '../../../testing/test-app';
import { CLOCK } from '../../core/clock';
import { TimeZones } from '../../core/time-zone/time-zones';
import { HouseholdDayNote } from './household-day-note';

describe('the day of the household', () => {
  async function note(household: string, device: string, language: 'de' | 'en' = 'en') {
    TestBed.configureTestingModule({
      providers: [
        ...provideTestApp(),
        { provide: CLOCK, useValue: () => new Date('2026-12-14T18:00:00Z') },
      ],
    });
    vi.spyOn(TestBed.inject(TimeZones), 'device').mockReturnValue(device);
    await startSession(
      {},
      withHouseholds(me({}, language), [sharedSummary({ timeZone: household })]),
    );
    const fixture = TestBed.createComponent(HouseholdDayNote);
    await fixture.whenStable();
    return textOf(fixture.nativeElement as HTMLElement);
  }

  it('says which day counts when the device is in another time zone', async () => {
    expect(await note('Asia/Tokyo', 'Europe/Berlin')).toBe(
      'The household’s day counts: in Tokyo, today is 15 December.',
    );
  });

  it('says it in German', async () => {
    expect(await note('Asia/Tokyo', 'Europe/Berlin', 'de')).toBe(
      'Es zählt der Tag des Haushalts: In Tokio ist heute der 15. Dezember.',
    );
  });

  it.each(['Europe/Berlin', 'Europe/Vienna'])('is quiet on a device in %s', async (device) => {
    expect(await note('Europe/Berlin', device)).toBe('');
  });
});
