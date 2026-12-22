import type { BookingSource, BookingType, Language } from '@fintrack/shared';
import type { ExportFilter } from './export-format.js';

/**
 * One booking as the export shows it (B11): user text as stored, the rest as data that each
 * format renders itself.
 */
export interface ExportRow {
  /** `YYYY-MM-DD`. */
  bookingDate: string;
  goalName: string;
  /** `null` when the user cannot see the accounts (the column is then left out). */
  accountName: string | null;
  type: BookingType;
  /** Always positive; the direction is in `type`. */
  amountCents: number;
  note: string | null;
  source: BookingSource;
  /** `null` once the user who made it has deleted their account (“Deleted user”). */
  createdByName: string | null;
}

/** The bookings of one export, newest booking date first, and how to show them. */
export interface ExportTable {
  language: Language;
  /** Whether the user may see the accounts; without, the account column is left out entirely. */
  showAccount: boolean;
  rows: readonly ExportRow[];
}

/** An export as a PDF shows it: the table, with the household, the filter and the moment. */
export interface ExportDocument extends ExportTable {
  /** `null` for the untouched private household, shown with its translated name. */
  householdName: string | null;
  filter: ExportFilter;
  createdAt: Date;
  /** Of the household: `createdAt` is written in it. */
  timeZone: string;
}
