import { TestBed } from '@angular/core/testing';
import { sharedSummary, withHouseholds } from '../../../testing/households';
import {
  click,
  me,
  provideTestApp,
  startSession,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { CLOCK } from '../../core/clock';
import { LanguageService } from '../../i18n/language.service';
import { BookingDateField } from './booking-date-field';

describe('BookingDateField', () => {
  /** The field shortly before midnight in Berlin on 1 January 2027. */
  async function create(initial = '2027-01-01') {
    let now = new Date('2027-01-01T23:50:00+01:00');
    TestBed.configureTestingModule({
      providers: [...provideTestApp(), { provide: CLOCK, useValue: () => now }],
    });
    TestBed.inject(LanguageService).useAccountLanguage('en');
    const fixture = TestBed.createComponent(BookingDateField);
    fixture.componentRef.setInput('value', initial);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    return {
      root,
      value: () => fixture.componentInstance.value(),
      pressed: () => [...root.querySelectorAll('button[aria-pressed="true"]')].map(textOf),
      later: (date: Date) => (now = date),
      choose: async (label: string) => {
        click(root, label);
        await fixture.whenStable();
      },
      type: async (date: string) => {
        typeInto(root, 'bookingDate', date);
        await fixture.whenStable();
      },
    };
  }

  it('starts with today and offers the two days before', async () => {
    const { root, pressed, value, choose } = await create();
    expect([...root.querySelectorAll('button')].map(textOf)).toEqual([
      'Today',
      'Yesterday',
      '2 days ago',
      'Other date',
    ]);
    expect(pressed()).toEqual(['Today']);
    expect(root.querySelector('input')).toBeNull();
    await choose('Yesterday');
    expect(value()).toBe('2026-12-31');
    await choose('2 days ago');
    expect(value()).toBe('2026-12-30');
    expect(pressed()).toEqual(['2 days ago']);
  });

  it('counts the days of the household, not of the device', async () => {
    TestBed.configureTestingModule({
      providers: [
        ...provideTestApp(),
        { provide: CLOCK, useValue: () => new Date('2026-12-14T18:00:00Z') },
      ],
    });
    await startSession(
      {},
      withHouseholds(me({}, 'en'), [sharedSummary({ timeZone: 'Asia/Tokyo' })]),
    );
    const fixture = TestBed.createComponent(BookingDateField);
    fixture.componentRef.setInput('value', '2026-12-15');
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    expect(textOf(root.querySelector('button[aria-pressed="true"]'))).toBe('Today');
    expect(textOf(root)).toContain('in Tokyo, today is 15 December');
    click(root, 'Yesterday');
    expect(fixture.componentInstance.value()).toBe('2026-12-14');
  });

  it('keeps the chosen chip when it is tapped again', async () => {
    const { pressed, value, choose } = await create();
    await choose('Today');
    expect(pressed()).toEqual(['Today']);
    expect(value()).toBe('2027-01-01');
  });

  it('takes another date from 2000 up to today', async () => {
    const { root, value, choose, type } = await create();
    await choose('Other date');
    expect(value()).toBeUndefined();
    const input = root.querySelector('input');
    expect([input?.min, input?.max]).toEqual(['2000-01-01', '2027-01-01']);
    await type('2026-11-03');
    expect(value()).toBe('2026-11-03');
    await type('2027-01-02');
    expect(value()).toBeUndefined();
    await type('1999-12-31');
    expect(value()).toBeUndefined();
  });

  describe('with the date of a saved booking', () => {
    const shown = (root: ParentNode) =>
      root.querySelector<HTMLInputElement>('input[name="bookingDate"]');

    it.each([
      ['2027-01-01', 'Today'],
      ['2026-12-31', 'Yesterday'],
      ['2026-12-30', '2 days ago'],
    ])('%s starts with “%s”', async (date, label) => {
      const { root, pressed, value } = await create(date);
      expect(pressed()).toEqual([label]);
      expect(shown(root)).toBeNull();
      expect(value()).toBe(date);
    });

    it('starts with an older date in its field', async () => {
      const { root, pressed, value } = await create('2026-11-03');
      expect(pressed()).toEqual(['Other date']);
      expect(shown(root)?.value).toBe('2026-11-03');
      expect(value()).toBe('2026-11-03');
    });

    // Somebody east of here booked it when their day had begun.
    it('keeps a date that is still tomorrow here', async () => {
      const { root, value, choose, type } = await create('2027-01-02');
      expect([shown(root)?.value, shown(root)?.max]).toEqual(['2027-01-02', '2027-01-02']);
      await choose('Today');
      await choose('Other date');
      expect(value()).toBe('2027-01-02');
      await type('2027-01-03');
      expect(value()).toBeUndefined();
    });
  });

  it('follows the clock past midnight', async () => {
    const { value, choose, later } = await create();
    later(new Date('2027-01-02T00:05:00+01:00'));
    expect(value()).toBe('2027-01-01');
    await choose('Yesterday');
    expect(value()).toBe('2027-01-01');
  });
});
