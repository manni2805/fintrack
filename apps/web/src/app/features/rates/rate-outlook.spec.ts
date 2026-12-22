import { TestBed } from '@angular/core/testing';
import type { RateInfo } from '@fintrack/shared';
import { TranslocoService } from '@jsverse/transloco';
import { NOW } from '../../../testing/accounts';
import { rateInfo } from '../../../testing/goals';
import { me, provideTestApp, startSession } from '../../../testing/test-app';
import { CLOCK } from '../../core/clock';
import { FormatService } from '../../core/format/format.service';
import { type RateValues, rateOutlook, ratePreview } from './rate-outlook';

const TODAY = '2026-12-15';
const goal = { savedCents: 13_000, targetCents: 52_000 };
const monthly = (values: Partial<RateValues> = {}): RateValues => ({
  amountCents: 4_500,
  rhythm: { type: 'monthly' },
  startDate: '2026-12-28',
  endRule: { type: 'never' },
  ...values,
});

describe('rateOutlook', () => {
  const none = { dueNow: 0, ends: false, reached: false };

  it.each<[string, Partial<RateValues>, object]>([
    ['starts later', {}, { ...none, next: '2026-12-28' }],
    ['starts today', { startDate: TODAY }, { ...none, dueNow: 1, next: '2027-01-15' }],
    [
      'books its only deposit today',
      { startDate: TODAY, endRule: { type: 'count', count: 1 } },
      { ...none, dueNow: 1, ends: true, next: null },
    ],
    [
      'has no date left after today',
      { startDate: TODAY, endRule: { type: 'date', date: '2027-01-14' } },
      { ...none, dueNow: 1, next: null },
    ],
    [
      'reaches the goal today',
      { startDate: TODAY, amountCents: 39_000, endRule: { type: 'goal' } },
      { ...none, dueNow: 1, ends: true, next: null },
    ],
  ])('of a new rate that %s', (_, values, expected) => {
    expect(rateOutlook(monthly(values), goal, TODAY)).toEqual(expected);
  });

  it('ends with a goal that is reached already, without a deposit', () => {
    const full = { savedCents: 52_000, targetCents: 52_000 };
    const toGoal = monthly({ endRule: { type: 'goal' } });
    expect(rateOutlook(toGoal, full, TODAY)).toEqual({
      ...none,
      reached: true,
      next: '2026-12-28',
    });
    expect(rateOutlook({ ...toGoal, startDate: TODAY }, full, TODAY)).toEqual({
      ...none,
      reached: true,
      ends: true,
      next: null,
    });
    expect(rateOutlook(monthly(), full, TODAY).reached).toBe(false);
  });

  describe('of a rate that has booked 11 deposits, the last one on 28 November', () => {
    const rate = rateInfo({ endRule: { type: 'never' } });
    const stored = monthly({ startDate: rate.startDate });

    it.each<[string, Partial<RateValues>, object]>([
      ['goes on as before', {}, { ...none, next: '2026-12-28' }],
      [
        'ends when its number is reached',
        { endRule: { type: 'count', count: 11 } },
        { ...none, ends: true, next: null },
      ],
      [
        'goes on up to a higher number',
        { endRule: { type: 'count', count: 12 } },
        { ...none, next: '2026-12-28' },
      ],
      [
        'ends when its end date has passed',
        { endRule: { type: 'date', date: '2026-12-14' } },
        { ...none, ends: true, next: null },
      ],
      [
        'has no date left before an end date ahead',
        { endRule: { type: 'date', date: '2026-12-20' } },
        { ...none, next: null },
      ],
      // Weekly from 28 January on: 2 and 9 December have passed since the last deposit.
      [
        'catches up on the dates of a shorter rhythm',
        { rhythm: { type: 'weekly' } },
        { ...none, dueNow: 2, next: '2026-12-16' },
      ],
      ['starts again today', { startDate: TODAY }, { ...none, dueNow: 1, next: '2027-01-15' }],
    ])('%s', (_, values, expected) => {
      expect(rateOutlook({ ...stored, ...values }, goal, TODAY, rate)).toEqual(expected);
    });

    it('does not book a day again that is booked already', () => {
      const today = rateInfo({
        startDate: TODAY,
        lastRunOn: TODAY,
        nextDate: '2027-01-15',
        executedCount: 1,
      });
      const values = monthly({ startDate: TODAY });
      expect(rateOutlook(values, goal, TODAY, today)).toEqual({ ...none, next: '2027-01-15' });
    });

    // Its dates were changed after the deposit of 14 December: the next one of the new dates is the 28th.
    it('counts from the last deposit, not from the dates as they are now', () => {
      const changed = rateInfo({ lastRunOn: '2026-12-14', nextDate: '2026-12-28' });
      const values = monthly({ startDate: changed.startDate, rhythm: { type: 'weekly' } });
      expect(rateOutlook(values, goal, TODAY, changed)).toEqual({ ...none, next: '2026-12-16' });
    });

    it('books today when the daily run has not done it yet', () => {
      const due = rateInfo({ startDate: '2026-01-15', lastRunOn: '2026-11-15', nextDate: TODAY });
      const values = monthly({ startDate: '2026-01-15' });
      expect(rateOutlook(values, goal, TODAY, due).dueNow).toBe(1);
    });
  });
});

describe('ratePreview', () => {
  async function say(values: Partial<RateValues>, language: 'de' | 'en', rate?: RateInfo) {
    TestBed.configureTestingModule({
      providers: [...provideTestApp(), { provide: CLOCK, useValue: () => NOW }],
    });
    await startSession({}, me({}, language));
    const all = monthly(values);
    const outlook = rateOutlook(all, goal, TODAY, rate);
    const transloco = TestBed.inject(TranslocoService);
    return ratePreview(all, outlook, {
      goal,
      isNew: !rate,
      format: TestBed.inject(FormatService),
    })
      .map(({ key, params }) => transloco.translate<string>(key, params))
      .join(' ')
      .replace(/\s/g, ' '); // without the no-break spaces of amounts
  }

  it.each<[Partial<RateValues>, string, string]>([
    [
      {},
      'Ab 28. Dezember kommen 45,00 € monatlich dazu, bis du die Sparrate beendest.',
      'Adds €45.00 monthly from 28 December until you end the savings rate.',
    ],
    [
      { endRule: { type: 'goal' } },
      'Ab 28. Dezember kommen 45,00 € monatlich dazu, bis 520,00 € angespart sind.',
      'Adds €45.00 monthly from 28 December until €520.00 is saved.',
    ],
    [
      { endRule: { type: 'date', date: '2027-03-01' } },
      'Ab 28. Dezember kommen 45,00 € monatlich dazu, längstens bis 1. März 2027.',
      'Adds €45.00 monthly from 28 December until 1 March 2027 at the latest.',
    ],
    [
      { endRule: { type: 'count', count: 12 } },
      'Ab 28. Dezember kommen 45,00 € monatlich dazu, bis 12 Einzahlungen gebucht sind.',
      'Adds €45.00 monthly from 28 December until 12 deposits are booked.',
    ],
    [
      { startDate: TODAY, rhythm: { type: 'custom', every: 10, unit: 'day' } },
      'Die erste Einzahlung wird sofort gebucht. Ab 25. Dezember kommen 45,00 € alle 10 Tage dazu, bis du die Sparrate beendest.',
      'The first deposit is booked at once. Adds €45.00 every 10 days from 25 December until you end the savings rate.',
    ],
    [
      { startDate: TODAY, endRule: { type: 'count', count: 1 } },
      'Die erste Einzahlung wird sofort gebucht. Danach ist die Sparrate beendet.',
      'The first deposit is booked at once. After that the savings rate ends.',
    ],
    [
      { startDate: TODAY, endRule: { type: 'date', date: TODAY } },
      'Die erste Einzahlung wird sofort gebucht. Weitere Einzahlungen folgen nicht.',
      'The first deposit is booked at once. No more deposits follow.',
    ],
  ])('says what a new rate will do: %j', async (values, german, english) => {
    expect(await say(values, 'de')).toBe(german);
    TestBed.resetTestingModule();
    expect(await say(values, 'en')).toBe(english);
  });

  it('says that a change ends the rate at once', async () => {
    const values = { startDate: '2026-01-28', endRule: { type: 'count' as const, count: 11 } };
    expect(await say(values, 'de', rateInfo())).toBe('Mit dieser Änderung endet die Sparrate.');
  });

  it('says what a change books at once', async () => {
    const values = { startDate: '2026-01-28', rhythm: { type: 'weekly' as const } };
    expect(await say(values, 'de', rateInfo())).toBe(
      '2 Einzahlungen werden sofort gebucht. Ab 16. Dezember kommen 45,00 € wöchentlich dazu, bis du die Sparrate beendest.',
    );
  });
});
