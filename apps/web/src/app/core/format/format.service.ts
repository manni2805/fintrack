import { Injectable, inject } from '@angular/core';
import type { RepeatRule } from '@fintrack/shared';
import { TranslocoService } from '@jsverse/transloco';
import { PnI18n } from '@manni2805/pane/core';
import { CLOCK } from '../clock';
import { MINUS, formatMoney } from './money';

/** A calendar day as `YYYY-MM-DD` (as the API sends dates), an ISO timestamp or a `Date`. */
export type DateInput = Date | string;

/** The direction of a booking (`booking.type` in the data model). */
export type BookingType = 'in' | 'out';

/** Narrow no-break space between the sign and a signed amount (i18n.md → Formats). */
const NARROW_NBSP = ' ';
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Due dates this many days away or more are counted in months (i18n.md → Formats). */
const MONTHS_FROM_DAYS = 45;

/** Relative day → Transloco key (`date.*`); other days are shown as a date. */
const RELATIVE_DAYS = new Map<number, string>([
  [0, 'date.today'],
  [-1, 'date.yesterday'],
  [-2, 'date.dayBeforeYesterday'],
  [1, 'date.tomorrow'],
]);

/**
 * Formats money, dates and percentages in the active language (`de-DE` / `en-GB`, currency always
 * EUR). The locale comes from `PnI18n.locale()`, so FinTrack and Pane never disagree; the language
 * itself is switched only by `LanguageService`. Words ("Heute", "Today" …) come from Transloco.
 *
 * Every method reads the locale when it is called, so a computed signal or a template that calls it
 * updates after a language switch.
 */
@Injectable({ providedIn: 'root' })
export class FormatService {
  private readonly pane = inject(PnI18n);
  private readonly transloco = inject(TranslocoService);
  private readonly now = inject(CLOCK);

  /** `1.234,56 €` / `€1,234.56`; negative amounts with a typographic minus. */
  money(cents: number): string {
    return formatMoney(cents, this.pane.locale());
  }

  /**
   * An amount as an amount field shows it, without the currency sign (the field shows "€" as its
   * prefix or suffix): `1.234,56` / `1,234.56`. `parseAmountToCents()` reads it back in both
   * languages.
   */
  amountText(cents: number): string {
    if (!Number.isSafeInteger(cents)) {
      throw new RangeError(`amountText() needs whole cents, got ${cents}`);
    }
    // Display only, as in formatMoney().
    return new Intl.NumberFormat(this.pane.locale(), {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(cents / 100);
  }

  /**
   * A booking with its direction: `+ 45,00 €` / `− 45,00 €` (narrow no-break space after the sign).
   * The sign comes from `type`; the amount is used without its sign, as `amount_cents` is positive.
   */
  signedMoney(cents: number, type: BookingType): string {
    const sign = type === 'in' ? '+' : MINUS;
    return `${sign}${NARROW_NBSP}${this.money(Math.abs(cents))}`;
  }

  /** A ratio as whole percent: `0.8` → `80 %` / `80%` (rounded half away from zero). */
  percent(ratio: number): string {
    return new Intl.NumberFormat(this.pane.locale(), {
      style: 'percent',
      maximumFractionDigits: 0,
    }).format(ratio);
  }

  /** A number of things, e.g. bookings, with the separator of thousands: `12.345` / `12,345`. */
  count(n: number): string {
    return new Intl.NumberFormat(this.pane.locale(), { maximumFractionDigits: 0 }).format(n);
  }

  /**
   * The size of something large, e.g. the database, in decimal units: `8,1 MB` / `8.1 MB`, without
   * decimals from 10 MB on, and in GB from 10 GB on.
   */
  megabytes(bytes: number): string {
    const megabytes = bytes / 1_000_000;
    const inGigabytes = megabytes >= 10_000;
    return new Intl.NumberFormat(this.pane.locale(), {
      style: 'unit',
      unit: inGigabytes ? 'gigabyte' : 'megabyte',
      maximumFractionDigits: megabytes < 10 ? 1 : 0,
    }).format(inGigabytes ? megabytes / 1000 : megabytes);
  }

  /**
   * A calendar day: `long` → `28. November` / `28 November`, `short` → `28. Nov.` / `28 Nov`. The
   * year is added only when it is not the current year: `28. November 2025`.
   */
  date(value: DateInput, style: 'short' | 'long' = 'long'): string {
    const day = toDate(value);
    const otherYear = day.getFullYear() !== this.now().getFullYear();
    return new Intl.DateTimeFormat(this.pane.locale(), {
      day: 'numeric',
      month: style,
      ...(otherYear ? { year: 'numeric' } : {}),
    }).format(day);
  }

  /**
   * How far away a due date is from `today`, by default the one of the device; for a date of the
   * household pass `HouseholdDay.today()` (ADR 0032).
   *
   * As in i18n.md → Formats: `heute fällig` / `due today` on the day,
   * `noch 15 Tage` / `15 days left` up to 44 days, from 45 days on whole calendar months rounded
   * down (`noch 5 Monate` / `5 months left`), and when overdue always days
   * (`seit 3 Tagen fällig` / `due 3 days ago`).
   */
  due(value: DateInput, today: DateInput = this.now()): string {
    const from = toDate(today);
    const day = toDate(value);
    const days = daysBetween(from, day);
    if (days < 0) return this.text('date.overdue', { n: -days });
    if (days === 0) return this.text('date.dueToday');
    if (days < MONTHS_FROM_DAYS) return this.text('date.daysLeft', { n: days });
    return this.text('date.monthsLeft', { n: wholeMonthsBetween(from, day) });
  }

  /** A time on the 24-hour clock: `00:59 Uhr` / `00:59`. */
  time(value: DateInput): string {
    return this.text('date.time', { time: this.clock(value) });
  }

  /** Only the digits, for a column of times (S35): `00:59`. */
  clock(value: DateInput): string {
    return new Intl.DateTimeFormat(this.pane.locale(), {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(toDate(value));
  }

  /** `Samstag` / `Saturday`. */
  weekday(value: DateInput): string {
    return new Intl.DateTimeFormat(this.pane.locale(), { weekday: 'long' }).format(toDate(value));
  }

  /** A month of any year, from 1 on: `Dezember` / `December`. */
  month(month: number): string {
    return new Intl.DateTimeFormat(this.pane.locale(), { month: 'long' }).format(
      new Date(2026, month - 1, 1),
    );
  }

  /**
   * A month (`YYYY-MM`) in a row of months that ends with `latest`, e.g. below a chart: `Dez` / `Dec`,
   * with the year when it is another one than that of `latest`: `Dez ’26` / `Dec ’26`. Four digits
   * would be cut below the bars on a small phone.
   */
  shortMonth(month: string, latest: string): string {
    const name = new Intl.DateTimeFormat(this.pane.locale(), { month: 'short' }).format(
      toDate(`${month}-01`),
    );
    return month.slice(0, 4) === latest.slice(0, 4) ? name : `${name} ’${month.slice(2, 4)}`;
  }

  /** A point in time, e.g. when a booking was made: `28. November, 09:07 Uhr`. */
  moment(value: DateInput): string {
    return `${this.date(value)}, ${this.time(value)}`;
  }

  /**
   * Today, Yesterday, the day before yesterday and Tomorrow in words, any other day as `date()`;
   * `today` as in `due()`.
   */
  relativeDay(value: DateInput, today: DateInput = this.now()): string {
    const key = RELATIVE_DAYS.get(daysBetween(toDate(today), toDate(value)));
    return key ? this.text(key) : this.date(value);
  }

  /** When something happened, in a row of facts: `Gestern, 07:21 Uhr`, later `28. November, 09:07 Uhr`. */
  relativeMoment(value: DateInput): string {
    return `${this.relativeDay(value)}, ${this.time(value)}`;
  }

  /** As `relativeDay()`, for the middle of a sentence: `heute`, `yesterday`, `5. Dezember`. */
  relativeDayInSentence(value: DateInput): string {
    const key = RELATIVE_DAYS.get(daysBetween(this.now(), toDate(value)));
    return key ? this.text(key).toLocaleLowerCase(this.pane.locale()) : this.date(value);
  }

  /**
   * The time of the data in the offline line, inside a sentence: `heute, 00:29 Uhr` / `today, 00:29`,
   * later `28. November, 09:07 Uhr`.
   */
  asOf(value: DateInput): string {
    return `${this.relativeDayInSentence(value)}, ${this.time(value)}`;
  }

  /** How often a savings goal repeats: `Jährlich` / `Yearly`, `Alle 2 Wochen` / `Every 2 weeks`. */
  rhythm(rule: RepeatRule): string {
    return this.repeated('rhythm', rule);
  }

  /** A savings rate with its rhythm: `45,00 € monatlich` / `€45.00 monthly`. */
  rate({ amountCents, rhythm }: { amountCents: number; rhythm: RepeatRule }): string {
    return this.repeated('rate.amount', rhythm, { amount: this.money(amountCents) });
  }

  private repeated(key: string, rule: RepeatRule, params: Record<string, unknown> = {}): string {
    return rule.type === 'custom'
      ? this.text(`${key}.custom.${rule.unit}`, { ...params, n: rule.every })
      : this.text(`${key}.${rule.type}`, params);
  }

  /**
   * A text from Transloco in the active language. Reading Pane's language signal makes a
   * computed() or template update after a language switch (`translate()` itself is not reactive).
   */
  private text(key: string, params: Record<string, unknown> = {}): string {
    return this.transloco.translate(key, params, this.pane.lang());
  }
}

/**
 * Reads a calendar day (`YYYY-MM-DD`) as local midnight – `new Date('2026-12-01')` would be
 * midnight UTC, the day before west of Greenwich – and other strings only as ISO timestamps.
 */
function toDate(value: DateInput): Date {
  let date = new Date(Number.NaN);
  if (value instanceof Date) {
    date = value;
  } else if (ISO_DAY.test(value)) {
    const [year, month, day] = value.split('-').map(Number) as [number, number, number];
    const local = new Date(year, month - 1, day);
    // `2026-02-31` would roll over into March.
    if (local.getMonth() === month - 1) date = local;
  } else if (ISO_TIMESTAMP.test(value)) {
    date = new Date(value);
  }
  if (Number.isNaN(date.getTime())) throw new RangeError(`Not a date: ${String(value)}`);
  return date;
}

/** Whole calendar months from `from` to `to`, rounded down: 8 Dec → 7 Feb is one month. */
function wholeMonthsBetween(from: Date, to: Date): number {
  const months = (to.getFullYear() - from.getFullYear()) * 12 + to.getMonth() - from.getMonth();
  return to.getDate() < from.getDate() ? months - 1 : months;
}

/** Whole calendar days from `from` to `to` in local time; daylight saving time does not matter. */
function daysBetween(from: Date, to: Date): number {
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((day(to) - day(from)) / DAY_MS);
}
