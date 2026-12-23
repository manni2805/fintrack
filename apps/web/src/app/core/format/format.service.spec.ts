import { computed } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { RateRhythm, RepeatRule } from '@fintrack/shared';
import { TranslocoTestingModule } from '@jsverse/transloco';
import de from '../../../../public/i18n/de.json';
import en from '../../../../public/i18n/en.json';
import { type AppLang, LanguageService } from '../../i18n/language.service';
import { provideIcuTranspiler } from '../../i18n/icu-transpiler';
import { translocoConfig } from '../../i18n/transloco-config';
import { CLOCK } from '../clock';
import { FormatService } from './format.service';
import { parseAmountToCents } from './parse-amount';

/** Narrow no-break space (between sign and amount) and no-break space (from Intl). */
const NNBSP = ' ';
const NBSP = ' ';
const MINUS = '−';

/** "Now" in every test: Tuesday, 8 December 2026, 10:30 local time. */
const NOW = new Date(2026, 11, 8, 10, 30);

describe('FormatService', () => {
  const setup = (lang: AppLang) => {
    TestBed.configureTestingModule({
      imports: [
        TranslocoTestingModule.forRoot({
          langs: { de, en },
          translocoConfig,
          preloadLangs: true,
        }),
      ],
      providers: [provideIcuTranspiler(), { provide: CLOCK, useValue: () => new Date(NOW) }],
    });
    TestBed.inject(LanguageService).use(lang);
    return TestBed.inject(FormatService);
  };

  afterEach(() => document.documentElement.setAttribute('lang', 'en'));

  // Every row of the Formats table in docs/reference/i18n.md, in both languages.
  describe.each<[AppLang, Record<string, string>]>([
    [
      'de',
      {
        amount: `1.234,56${NBSP}€`,
        deposit: `+${NNBSP}45,00${NBSP}€`,
        withdrawal: `${MINUS}${NNBSP}45,00${NBSP}€`,
        percent: `80${NBSP}%`,
        count: '12.345',
        dateCurrentYear: '28. November',
        dateOtherYear: '28. November 2025',
        today: 'Heute',
        yesterday: 'Gestern',
        dayBeforeYesterday: 'Vorgestern',
        tomorrow: 'Morgen',
        daysLeft: 'noch 15 Tage',
        monthsLeft: 'noch 5 Monate',
        overdue: 'seit 3 Tagen fällig',
        time: '00:59 Uhr',
      },
    ],
    [
      'en',
      {
        amount: '€1,234.56',
        deposit: `+${NNBSP}€45.00`,
        withdrawal: `${MINUS}${NNBSP}€45.00`,
        percent: '80%',
        count: '12,345',
        dateCurrentYear: '28 November',
        dateOtherYear: '28 November 2025',
        today: 'Today',
        yesterday: 'Yesterday',
        dayBeforeYesterday: '2 days ago',
        tomorrow: 'Tomorrow',
        daysLeft: '15 days left',
        monthsLeft: '5 months left',
        overdue: 'due 3 days ago',
        time: '00:59',
      },
    ],
  ])('Formats table in %s', (lang, expected) => {
    it('Amount', () => {
      expect(setup(lang).money(123456)).toBe(expected['amount']);
    });

    it('Signed booking: deposit', () => {
      expect(setup(lang).signedMoney(4500, 'in')).toBe(expected['deposit']);
    });

    it('Signed booking: withdrawal', () => {
      expect(setup(lang).signedMoney(4500, 'out')).toBe(expected['withdrawal']);
    });

    it('Percent', () => {
      expect(setup(lang).percent(0.8)).toBe(expected['percent']);
    });

    it('Count', () => {
      expect(setup(lang).count(12_345)).toBe(expected['count']);
    });

    it('Date (current year)', () => {
      expect(setup(lang).date('2026-11-28', 'long')).toBe(expected['dateCurrentYear']);
    });

    it('Date (other year)', () => {
      expect(setup(lang).date('2025-11-28', 'long')).toBe(expected['dateOtherYear']);
    });

    it.each([
      ['today', '2026-12-08'],
      ['yesterday', '2026-12-07'],
      ['dayBeforeYesterday', '2026-12-06'],
      ['tomorrow', '2026-12-09'],
    ])('Relative: %s', (key, day) => {
      expect(setup(lang).relativeDay(day)).toBe(expected[key]);
    });

    it.each([
      ['daysLeft', '2026-12-23'],
      ['monthsLeft', '2027-05-08'],
      ['overdue', '2026-12-05'],
    ])('Due: %s', (key, day) => {
      expect(setup(lang).due(day)).toBe(expected[key]);
    });

    it('Time', () => {
      expect(setup(lang).time(new Date(2026, 11, 8, 0, 59))).toBe(expected['time']);
    });
  });

  describe('due', () => {
    it.each<[AppLang, string, string]>([
      ['de', '2026-12-08', 'heute fällig'],
      ['en', '2026-12-08', 'due today'],
      ['de', '2026-12-09', 'noch 1 Tag'],
      ['en', '2026-12-09', '1 day left'],
      ['de', '2027-01-21', 'noch 44 Tage'],
      // From 45 days on: whole calendar months, rounded down.
      ['de', '2027-01-22', 'noch 1 Monat'],
      ['en', '2027-01-22', '1 month left'],
      ['de', '2027-02-07', 'noch 1 Monat'],
      ['de', '2027-02-08', 'noch 2 Monate'],
      ['en', '2028-12-08', '24 months left'],
      // Overdue: always days.
      ['de', '2026-12-07', 'seit 1 Tag fällig'],
      ['en', '2026-12-07', 'due 1 day ago'],
      ['de', '2025-11-03', 'seit 400 Tagen fällig'],
    ])('%s: due on %s → %j', (lang, day, text) => {
      expect(setup(lang).due(day)).toBe(text);
    });

    it('counts calendar months at the end of a month', () => {
      TestBed.overrideProvider(CLOCK, { useValue: () => new Date(2027, 0, 31, 12, 0) });
      const format = setup('en');
      // 45 days: 31 January → 17 March is one whole month (to 28 February) and some days.
      expect(format.due('2027-03-17')).toBe('1 month left');
      expect(format.due('2027-03-31')).toBe('2 months left');
    });
  });

  describe('time', () => {
    it.each<[AppLang, Date | string, string]>([
      ['de', new Date(2026, 11, 8, 23, 5), '23:05 Uhr'],
      ['en', new Date(2026, 11, 8, 23, 5), '23:05'],
      ['en', new Date(2026, 11, 8, 9, 7), '09:07'],
      ['de', new Date(2026, 11, 8, 13, 45).toISOString(), '13:45 Uhr'],
    ])('%s: %s → %j (24-hour clock)', (lang, value, text) => {
      expect(setup(lang).time(value)).toBe(text);
    });
  });

  describe('the details of a booking (S05)', () => {
    it.each<[AppLang, string, string]>([
      ['de', '2026-11-28', 'Samstag'],
      ['en', '2026-11-28', 'Saturday'],
      // A calendar day, not midnight UTC.
      ['en', '2026-12-01', 'Tuesday'],
    ])('%s: the weekday of %s is %s', (lang, day, text) => {
      expect(setup(lang).weekday(day)).toBe(text);
    });

    it.each<[AppLang, string, string]>([
      ['de', 'Januar', 'März'],
      ['en', 'January', 'March'],
    ])('%s: the months from %s on', (lang, january, march) => {
      const format = setup(lang);
      expect([format.month(1), format.month(3)]).toEqual([january, march]);
      expect(new Set(Array.from({ length: 12 }, (_, i) => format.month(i + 1))).size).toBe(12);
    });

    it.each<[AppLang, Date, string]>([
      ['de', new Date(2026, 10, 28, 9, 7), '28. November, 09:07 Uhr'],
      ['en', new Date(2025, 10, 28, 9, 7), '28 November 2025, 09:07'],
    ])('%s: the moment %s is %j', (lang, value, text) => {
      expect(setup(lang).moment(value.toISOString())).toBe(text);
    });
  });

  describe('money', () => {
    it.each<[AppLang, number, string]>([
      ['de', 0, `0,00${NBSP}€`],
      ['en', 0, '€0.00'],
      ['de', 1, `0,01${NBSP}€`],
      ['en', 99, '€0.99'],
      ['de', 123456789, `1.234.567,89${NBSP}€`],
      ['en', 123456789, '€1,234,567.89'],
      ['de', 99_999_999_999, `999.999.999,99${NBSP}€`],
    ])('%s: %i cents → %j', (lang, cents, text) => {
      expect(setup(lang).money(cents)).toBe(text);
    });

    it.each<[AppLang, string]>([
      ['de', `${MINUS}45,00${NBSP}€`],
      ['en', `${MINUS}€45.00`],
    ])('%s: a negative amount gets a typographic minus', (lang, text) => {
      expect(setup(lang).money(-4500)).toBe(text);
    });

    it.each([1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1])(
      'refuses %d, which is not a whole number of cents',
      (cents) => {
        expect(() => setup('de').money(cents)).toThrow(RangeError);
      },
    );

    it('follows a language switch', () => {
      const format = setup('de');
      expect(format.money(4500)).toBe(`45,00${NBSP}€`);
      TestBed.inject(LanguageService).use('en');
      expect(format.money(4500)).toBe('€45.00');
    });
  });

  describe('amountText', () => {
    it.each<[AppLang, number, string]>([
      ['de', 0, '0,00'],
      ['en', 0, '0.00'],
      ['de', 5, '0,05'],
      ['de', 123456, '1.234,56'],
      ['en', 123456, '1,234.56'],
      ['en', 99_999_999_999, '999,999,999.99'],
    ])('%s: %i cents → %j (no currency sign, for an amount field)', (lang, cents, text) => {
      expect(setup(lang).amountText(cents)).toBe(text);
    });

    it.each<AppLang>(['de', 'en'])('%s: parseAmountToCents reads the text back', (lang) => {
      const format = setup(lang);
      for (const cents of [0, 1, 99, 1250, 123456, 99_999_999_999]) {
        expect(parseAmountToCents(format.amountText(cents))).toBe(cents);
      }
    });

    it('refuses an amount that is not a whole number of cents', () => {
      expect(() => setup('en').amountText(12.5)).toThrow(RangeError);
    });
  });

  describe('signedMoney', () => {
    it.each<[AppLang, 'in' | 'out', string]>([
      ['de', 'in', `+${NNBSP}0,00${NBSP}€`],
      ['en', 'out', `${MINUS}${NNBSP}€1,234.56`],
    ])('%s %s', (lang, type, text) => {
      expect(setup(lang).signedMoney(type === 'in' ? 0 : 123456, type)).toBe(text);
    });

    it('takes the direction from the type, not from the sign of the amount', () => {
      expect(setup('en').signedMoney(-4500, 'in')).toBe(`+${NNBSP}€45.00`);
    });
  });

  describe('percent', () => {
    it.each<[AppLang, number, string]>([
      ['de', 0, `0${NBSP}%`],
      ['en', 1, '100%'],
      ['de', 0.625, `63${NBSP}%`],
      ['en', 0.004, '0%'],
      ['en', 1.5, '150%'],
    ])('%s: %d → %j (whole percent)', (lang, ratio, text) => {
      expect(setup(lang).percent(ratio)).toBe(text);
    });
  });

  describe('megabytes', () => {
    it.each([
      [0, '0 MB', '0 MB'],
      [8_123_456, '8,1 MB', '8.1 MB'],
      [9_949_999, '9,9 MB', '9.9 MB'],
      [10_400_000, '10 MB', '10 MB'],
      [48_300_000, '48 MB', '48 MB'],
      [1_536_000_000, '1.536 MB', '1,536 MB'],
      [12_300_000_000, '12 GB', '12 GB'],
    ])('shows %i bytes in decimal units', (bytes, german, english) => {
      const format = setup('de');
      // Which space stands before the unit is up to the browser.
      const shown = () => format.megabytes(bytes).replace(/\s/g, ' ');
      expect(shown()).toBe(german);
      TestBed.inject(LanguageService).use('en');
      expect(shown()).toBe(english);
    });
  });

  describe('date', () => {
    it.each<[AppLang, string, 'short' | 'long', string]>([
      ['de', '2026-11-28', 'short', '28. Nov.'],
      ['en', '2026-11-28', 'short', '28 Nov'],
      ['de', '2025-03-03', 'short', '3. März 2025'],
      ['en', '2025-03-03', 'short', '3 Mar 2025'],
      ['de', '2027-01-01', 'long', '1. Januar 2027'],
      ['en', '2026-01-01', 'long', '1 January'],
      ['en', '2026-12-31', 'long', '31 December'],
    ])('%s: %s %s → %j', (lang, day, style, text) => {
      expect(setup(lang).date(day, style)).toBe(text);
    });

    it('uses the long style by default', () => {
      expect(setup('en').date('2026-11-28')).toBe('28 November');
    });

    it('reads an ISO date as a calendar day, not as midnight UTC', () => {
      // `new Date('2026-12-01')` is midnight UTC, which is 30 November west of Greenwich.
      expect(setup('en').date('2026-12-01')).toBe('1 December');
    });

    it('takes Date objects and ISO timestamps in local time', () => {
      const format = setup('de');
      expect(format.date(new Date(2026, 10, 28, 23, 59))).toBe('28. November');
      expect(format.date(new Date(2026, 10, 28, 23, 59).toISOString())).toBe('28. November');
    });

    it.each(['28.11.2026', 'November 28, 2026', '2026-02-31', '2026-13-01', ''])(
      'refuses %j, which is not an ISO date',
      (value) => {
        expect(() => setup('de').date(value)).toThrow(RangeError);
      },
    );
  });

  describe('shortMonth', () => {
    it.each<[AppLang, string, string, string]>([
      ['de', '2026-12', '2026-12', 'Dez'],
      ['en', '2026-07', '2026-12', 'Jul'],
      ['de', '2026-12', '2027-02', 'Dez ’26'],
      ['en', '2026-12', '2027-02', 'Dec ’26'],
    ])('in %s names %s seen from %s “%s”', (lang, month, latest, expected) => {
      expect(setup(lang).shortMonth(month, latest)).toBe(expected);
    });
  });

  it('counts from another today, such as the one of the household', () => {
    const format = setup('en');
    expect(format.relativeDay('2026-12-10', '2026-12-10')).toBe('Today');
    expect(format.relativeDay('2026-12-10', '2026-12-11')).toBe('Yesterday');
    expect(format.due('2026-12-10', '2026-12-10')).toBe('due today');
    expect(format.due('2026-12-10', '2026-12-12')).toBe('due 2 days ago');
    expect(format.due('2027-03-10', '2026-12-10')).toBe('3 months left');
  });

  describe('relativeDay', () => {
    it.each<[AppLang, string, string]>([
      ['de', '2026-12-05', '5. Dezember'],
      ['en', '2026-12-10', '10 December'],
      ['de', '2025-12-08', '8. Dezember 2025'],
    ])('%s: %s is not near today → the date (%j)', (lang, day, text) => {
      expect(setup(lang).relativeDay(day)).toBe(text);
    });

    it('compares calendar days, not 24-hour periods', () => {
      const format = setup('en');
      expect(format.relativeDay(new Date(2026, 11, 7, 23, 59))).toBe('Yesterday');
      expect(format.relativeDay(new Date(2026, 11, 8, 0, 0))).toBe('Today');
      expect(format.relativeDay(new Date(2026, 11, 9, 0, 1))).toBe('Tomorrow');
    });

    it('works across a year boundary', () => {
      TestBed.overrideProvider(CLOCK, { useValue: () => new Date(2027, 0, 1, 9, 0) });
      const format = setup('de');
      expect(format.relativeDay('2026-12-31')).toBe('Gestern');
      expect(format.relativeDay('2026-12-30')).toBe('Vorgestern');
    });

    it('is written small inside a sentence, but a month keeps its capital', () => {
      const format = setup('de');
      expect(format.relativeDayInSentence('2026-12-08')).toBe('heute');
      expect(format.relativeDayInSentence('2026-12-07')).toBe('gestern');
      expect(format.relativeDayInSentence('2026-12-05')).toBe('5. Dezember');
    });

    it('follows a language switch', () => {
      const format = setup('de');
      expect(format.relativeDay('2026-12-08')).toBe('Heute');
      TestBed.inject(LanguageService).use('en');
      expect(format.relativeDay('2026-12-08')).toBe('Today');
    });
  });

  describe('rhythm of a goal or savings rate', () => {
    it.each<[RepeatRule, string, string]>([
      [{ type: 'none' }, 'Wiederholt sich nicht', 'Doesn’t repeat'],
      [{ type: 'weekly' }, 'Wöchentlich', 'Weekly'],
      [{ type: 'monthly' }, 'Monatlich', 'Monthly'],
      [{ type: 'quarterly' }, 'Vierteljährlich', 'Quarterly'],
      [{ type: 'halfyearly' }, 'Halbjährlich', 'Half-yearly'],
      [{ type: 'yearly' }, 'Jährlich', 'Yearly'],
      [{ type: 'custom', every: 1, unit: 'day' }, 'Jeden Tag', 'Every day'],
      [{ type: 'custom', every: 2, unit: 'week' }, 'Alle 2 Wochen', 'Every 2 weeks'],
      [{ type: 'custom', every: 1, unit: 'month' }, 'Jeden Monat', 'Every month'],
      [{ type: 'custom', every: 5, unit: 'year' }, 'Alle 5 Jahre', 'Every 5 years'],
    ])('%j', (rule, german, english) => {
      const format = setup('de');
      expect(format.rhythm(rule)).toBe(german);
      TestBed.inject(LanguageService).use('en');
      expect(format.rhythm(rule)).toBe(english);
    });

    it.each<[RateRhythm, string, string]>([
      [{ type: 'monthly' }, `45,00${NBSP}€ monatlich`, '€45.00 monthly'],
      [{ type: 'halfyearly' }, `45,00${NBSP}€ halbjährlich`, '€45.00 half-yearly'],
      [{ type: 'custom', every: 1, unit: 'week' }, `45,00${NBSP}€ jede Woche`, '€45.00 every week'],
      [
        { type: 'custom', every: 3, unit: 'month' },
        `45,00${NBSP}€ alle 3 Monate`,
        '€45.00 every 3 months',
      ],
    ])('with the amount of a savings rate: %j', (rhythm, german, english) => {
      const format = setup('de');
      expect(format.rate({ amountCents: 4500, rhythm })).toBe(german);
      TestBed.inject(LanguageService).use('en');
      expect(format.rate({ amountCents: 4500, rhythm })).toBe(english);
    });
  });

  describe('in a computed signal', () => {
    it.each<[string, (format: FormatService) => string, string, string]>([
      ['money', (f) => f.money(4500), `45,00${NBSP}€`, '€45.00'],
      ['date', (f) => f.date('2026-11-28'), '28. November', '28 November'],
      ['relativeDay (word)', (f) => f.relativeDay('2026-12-08'), 'Heute', 'Today'],
      ['relativeDay (date)', (f) => f.relativeDay('2026-12-01'), '1. Dezember', '1 December'],
      [
        'relativeMoment',
        (f) => f.relativeMoment(new Date(2026, 11, 7, 7, 21)),
        'Gestern, 07:21 Uhr',
        'Yesterday, 07:21',
      ],
      ['due', (f) => f.due('2026-12-23'), 'noch 15 Tage', '15 days left'],
      ['time', (f) => f.time(new Date(2026, 11, 8, 0, 59)), '00:59 Uhr', '00:59'],
      ['clock', (f) => f.clock(new Date(2026, 11, 8, 0, 59)), '00:59', '00:59'],
    ])('%s updates after a language switch', (_, read, german, english) => {
      const format = setup('de');
      const text = computed(() => read(format));
      expect(text()).toBe(german);
      TestBed.inject(LanguageService).use('en');
      expect(text()).toBe(english);
    });
  });
});
