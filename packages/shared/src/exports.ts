import type { Language } from './auth.js';
import type { BookingSource, BookingType } from './bookings.js';

/** The file formats of the export of bookings (B11, ADR 0004). */
export const EXPORT_FORMATS = ['csv', 'pdf'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

/**
 * An export holds at most this many bookings. More answer `422 EXPORT_TOO_LARGE` with
 * `{ limit, count }` before anything is built; the user narrows the filter.
 */
export const EXPORT_MAX_BOOKINGS = 10_000;

/**
 * The texts of the CSV and PDF export (ADR 0004), in the wording of the app. Placeholders in braces
 * are filled with `exportText()`. User data (names, notes) is never translated.
 */
export interface ExportTexts {
  /** Title of the PDF, followed by the name of the household. */
  title: string;
  /** The untouched private household, whose name is `null` (as `household.privateName`). */
  privateHousehold: string;
  columns: {
    date: string;
    goal: string;
    account: string;
    type: string;
    amount: string;
    note: string;
    source: string;
    createdBy: string;
  };
  types: Record<BookingType, string>;
  sources: Record<BookingSource, string>;
  /** Who made a booking once that account is deleted. */
  deletedUser: string;
  /** The filter line of the PDF: `Label: values`, parts joined with “ · ”. */
  filter: {
    all: string;
    year: string;
    month: string;
    account: string;
    goal: string;
    rate: string;
    /** `{n}`: how many savings rates are in the filter (they have no names). */
    rateCount: string;
    cycle: string;
    type: string;
    types: Record<BookingType, string>;
  };
  /** `{date}` and `{time}` of the moment in the time zone of the household. */
  createdAt: string;
  totals: { paidIn: string; paidOut: string; net: string };
  /** `{n}` bookings in the export. */
  count: { one: string; other: string };
  /** The PDF without a single booking. */
  none: string;
  /** Footer of every PDF page. */
  page: string;
}

export const EXPORT_TEXTS: Readonly<Record<Language, ExportTexts>> = {
  de: {
    title: 'Transaktionen',
    privateHousehold: 'Privat',
    columns: {
      date: 'Datum',
      goal: 'Sparziel',
      account: 'Konto',
      type: 'Typ',
      amount: 'Betrag',
      note: 'Notiz',
      source: 'Quelle',
      createdBy: 'Von',
    },
    types: { in: 'Einzahlung', out: 'Auszahlung' },
    sources: { manual: 'Von Hand', rate: 'Sparrate' },
    deletedUser: 'Gelöschte Person',
    filter: {
      all: 'Alle Transaktionen',
      year: 'Jahr',
      month: 'Monat',
      account: 'Konto',
      goal: 'Sparziel',
      rate: 'Sparrate',
      rateCount: '{n} ausgewählt',
      cycle: 'Durchlauf',
      type: 'Typ',
      types: { in: 'Einzahlungen', out: 'Auszahlungen' },
    },
    createdAt: 'Erstellt am {date}, {time} Uhr',
    totals: { paidIn: 'Eingezahlt', paidOut: 'Ausgezahlt', net: 'Saldo' },
    count: { one: '{n} Transaktion', other: '{n} Transaktionen' },
    none: 'Keine Transaktionen passen zum Filter.',
    page: 'Seite {n} von {count}',
  },
  en: {
    title: 'Transactions',
    privateHousehold: 'Private',
    columns: {
      date: 'Date',
      goal: 'Savings goal',
      account: 'Account',
      type: 'Type',
      amount: 'Amount',
      note: 'Note',
      source: 'Source',
      createdBy: 'By',
    },
    types: { in: 'Deposit', out: 'Withdrawal' },
    sources: { manual: 'Manual', rate: 'Savings rate' },
    deletedUser: 'Deleted user',
    filter: {
      all: 'All transactions',
      year: 'Year',
      month: 'Month',
      account: 'Account',
      goal: 'Savings goal',
      rate: 'Savings rate',
      rateCount: '{n} selected',
      cycle: 'Cycle',
      type: 'Type',
      types: { in: 'Deposits', out: 'Withdrawals' },
    },
    createdAt: 'Created on {date}, {time}',
    totals: { paidIn: 'Paid in', paidOut: 'Paid out', net: 'Net' },
    count: { one: '{n} transaction', other: '{n} transactions' },
    none: 'No transactions match the filter.',
    page: 'Page {n} of {count}',
  },
};

/** Fills the placeholders in one pass: a value that contains `{…}` is never filled again. */
export function exportText(
  template: string,
  values: Readonly<Record<string, string | number>>,
): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    values[name] === undefined ? match : String(values[name]),
  );
}
