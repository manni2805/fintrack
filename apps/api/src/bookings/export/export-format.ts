import {
  type BookingType,
  EXPORT_TEXTS,
  type ExportFormat,
  type Language,
  exportText,
  knownTimeZone,
} from '@fintrack/shared';

/** The formats of the app (i18n.md → Formats): German as `de-DE`, English as `en-GB`. */
const LOCALE: Readonly<Record<Language, string>> = { de: 'de-DE', en: 'en-GB' };

/** Typographic minus sign, as in the app; `Intl` uses the hyphen-minus. */
const MINUS = '−';
/** Between the sign and the amount of a booking, as in the app. */
const NARROW_NBSP = '\u202F';

/** `1.234,56 €` / `€1,234.56`; a negative amount with a typographic minus (as `formatMoney()`). */
export function money(cents: number, language: Language): string {
  if (!Number.isSafeInteger(cents)) {
    throw new RangeError(`An amount needs whole cents, got ${cents}`);
  }
  // Display only, no arithmetic: Intl rounds the nearest double to two decimals exactly.
  return new Intl.NumberFormat(LOCALE[language], { style: 'currency', currency: 'EUR' })
    .format(cents / 100)
    .replace('-', MINUS);
}

/** A booking with its direction: `+ 45,00 €` / `− €45.00`, as `signedMoney()` of the app. */
export const signedMoney = (cents: number, type: BookingType, language: Language): string =>
  `${type === 'in' ? '+' : MINUS}${NARROW_NBSP}${money(Math.abs(cents), language)}`;

/** A calendar day `YYYY-MM-DD` as `04.05.2026` / `04/05/2026`; it has no time zone. */
export function calendarDate(date: string, language: Language): string {
  return new Intl.DateTimeFormat(LOCALE[language], {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));
}

const monthName = (month: number, language: Language) =>
  new Intl.DateTimeFormat(LOCALE[language], { month: 'long', timeZone: 'UTC' }).format(
    new Date(Date.UTC(2000, month - 1, 1)),
  );

/** “Created on 18 December 2026, 14:05” in the time zone of the household (ADR 0032). */
export function createdAtLine(at: Date, language: Language, stored: string): string {
  const locale = LOCALE[language];
  const timeZone = knownTimeZone(stored);
  const date = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone,
  }).format(at);
  const time = new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  }).format(at);
  return exportText(EXPORT_TEXTS[language].createdAt, { date, time });
}

/** What the export was filtered by, with the names the user can see. */
export interface ExportFilter {
  years: readonly number[];
  months: readonly number[];
  accounts: readonly string[];
  goals: readonly string[];
  /** Savings rates have no names; only how many are in the filter. */
  rateCount: number;
  cycleNo: number | null;
  type: BookingType | null;
}

const ascending = (values: readonly number[]) => [...new Set(values)].sort((a, b) => a - b);

/**
 * The filter line of the PDF in words: `Year: 2026 · Month: May, June · Type: Deposits`, or
 * “All transactions”. Names stay as the user typed them.
 */
export function filterLine(filter: ExportFilter, language: Language): string {
  const texts = EXPORT_TEXTS[language].filter;
  const parts: [string, readonly (string | number)[]][] = [
    [texts.year, ascending(filter.years)],
    [texts.month, ascending(filter.months).map((month) => monthName(month, language))],
    [texts.account, filter.accounts],
    [texts.goal, filter.goals],
    [texts.cycle, filter.cycleNo === null ? [] : [filter.cycleNo]],
    [
      texts.rate,
      filter.rateCount === 0 ? [] : [exportText(texts.rateCount, { n: filter.rateCount })],
    ],
    [texts.type, filter.type === null ? [] : [texts.types[filter.type]]],
  ];
  const used = parts.filter(([, values]) => values.length > 0);
  return used.length === 0
    ? texts.all
    : used.map(([label, values]) => `${label}: ${values.join(', ')}`).join(' · ');
}

/** The only value of a filter, or `undefined` when it has none or several. */
const single = (values: readonly number[]) => {
  const distinct = new Set(values);
  return distinct.size === 1 ? [...distinct][0] : undefined;
};

/**
 * The name of the downloaded file: `fintrack-transactions-<year|all>[-<MM>].<format>`, the year
 * only when exactly one is filtered, the month likewise. ASCII only and without household or user
 * names, so a file name says nothing about whose data it holds.
 */
export function exportFileName(
  filter: Pick<ExportFilter, 'years' | 'months'>,
  format: ExportFormat,
): string {
  const year = single(filter.years);
  const month = single(filter.months);
  const monthPart = month === undefined ? '' : `-${String(month).padStart(2, '0')}`;
  return `fintrack-transactions-${year ?? 'all'}${monthPart}.${format}`;
}
