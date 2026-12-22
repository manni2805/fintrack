import { TestBed } from '@angular/core/testing';
import { sharedSummary, withHouseholds } from '../../../testing/households';
import { button, click, me, provideTestApp, startSession, textOf } from '../../../testing/test-app';
import { LanguageService } from '../../i18n/language.service';
import { CLOCK } from '../../core/clock';
import { DueDateField } from './due-date-field';

describe('DueDateField', () => {
  /** The field on 30 November 2026, late in the evening in Berlin. */
  async function create(value: string | null = null, now = new Date('2026-11-30T23:30:00+01:00')) {
    TestBed.configureTestingModule({
      providers: [...provideTestApp(), { provide: CLOCK, useValue: () => now }],
    });
    TestBed.inject(LanguageService).useAccountLanguage('en');
    const fixture = TestBed.createComponent(DueDateField);
    fixture.componentRef.setInput('value', value);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const choose = async (label: string) => {
      click(root, label);
      await fixture.whenStable();
    };
    const type = async (date: string) => {
      const input = root.querySelector('input')!;
      input.value = date;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await fixture.whenStable();
    };
    return { root, choose, type, fixture, value: () => fixture.componentInstance.value() };
  }
  const pressed = (root: HTMLElement) =>
    [...root.querySelectorAll('button[aria-pressed="true"]')].map(textOf);

  it('counts from today in the household', async () => {
    const { fixture, choose, value } = await create(null, new Date('2026-12-14T18:00:00Z'));
    await startSession(
      {},
      withHouseholds(me({}, 'en'), [sharedSummary({ timeZone: 'Asia/Tokyo' })]),
    );
    await fixture.whenStable();
    await choose('3 months');
    expect(value()).toBe('2027-03-15');
  });

  it('starts without a date', async () => {
    const { root, value } = await create();
    expect([...root.querySelectorAll('button')].map(textOf)).toEqual([
      '3 months',
      '6 months',
      '12 months',
      'Choose date',
      'No target date',
    ]);
    expect(pressed(root)).toEqual(['No target date']);
    expect(root.querySelector('input')).toBeNull();
    expect(value()).toBeNull();
  });

  it.each([
    ['3 months', '2027-02-28', '28 February 2027'],
    ['6 months', '2027-05-30', '30 May 2027'],
    ['12 months', '2027-11-30', '30 November 2027'],
  ])(
    '%s from today, at most the last day of the month, and says the day',
    async (label, date, text) => {
      const { root, choose, value } = await create();
      await choose(label);
      expect(value()).toBe(date);
      expect(pressed(root)).toEqual([label]);
      expect(textOf(root)).toContain(text);
    },
  );

  it('keeps the choice when its chip is pressed again', async () => {
    const { root, choose, value } = await create();
    await choose('3 months');
    await choose('3 months');
    expect(pressed(root)).toEqual(['3 months']);
    expect(value()).toBe('2027-02-28');
  });

  it('shows the date of a goal, which can be in the past', async () => {
    const { root, value } = await create('2020-05-05');
    expect(pressed(root)).toEqual(['Choose date']);
    expect(root.querySelector('input')?.value).toBe('2020-05-05');
    expect(value()).toBe('2020-05-05');
  });

  it('has no value while the chosen date is missing or impossible', async () => {
    const { root, choose, type, value } = await create();
    await choose('Choose date');
    expect(value()).toBeUndefined();
    // The browser reports the year while it is being typed.
    await type('0002-03-01');
    expect(value()).toBeUndefined();
    expect(root.querySelector('input')?.value).toBe('0002-03-01');
    await type('2027-03-01');
    expect(value()).toBe('2027-03-01');
    await choose('No target date');
    expect(value()).toBeNull();
  });

  it('starts choosing from the date of the last chip', async () => {
    const { root, choose, value } = await create();
    await choose('6 months');
    await choose('Choose date');
    expect(root.querySelector('input')?.value).toBe('2027-05-30');
    expect(value()).toBe('2027-05-30');
  });

  it('shows an error at the date', async () => {
    const { root, choose, fixture } = await create();
    await choose('Choose date');
    fixture.componentRef.setInput('error', 'Fill in this field.');
    await fixture.whenStable();
    expect(textOf(root.querySelector('pn-date-field'))).toContain('Fill in this field.');
    expect(button(root, 'Choose date')).toBeDefined();
  });
});
