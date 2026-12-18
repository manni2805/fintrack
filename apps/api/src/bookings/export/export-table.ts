import type { BookingSource, BookingType, Language } from '@fintrack/shared';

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
