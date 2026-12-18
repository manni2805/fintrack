import { EXPORT_TEXTS, type Language } from '@fintrack/shared';
import type { ExportRow, ExportTable } from './export-table.js';

/** Separators of a spreadsheet in each language (ADR 0004). */
const FORMAT: Readonly<Record<Language, { separator: string; decimal: string }>> = {
  de: { separator: ';', decimal: ',' },
  en: { separator: ',', decimal: '.' },
};

/**
 * A text cell that a spreadsheet would read as a formula gets a leading `'` (ADR 0004, OWASP CSV
 * injection). Only for text: amounts and dates are written by the server, and a prefix would turn
 * a negative amount into text.
 */
const FORMULA_START = /^[=+\-@\t\r]/;
const text = (value: string) => (FORMULA_START.test(value) ? `'${value}` : value);

/** `-1234,50` / `-1234.50`: signed, two decimals, no thousands separator, no currency sign. */
function amount({ type, amountCents }: ExportRow, decimal: string): string {
  const euros = Math.floor(amountCents / 100);
  const cents = String(amountCents % 100).padStart(2, '0');
  return `${type === 'out' ? '-' : ''}${euros}${decimal}${cents}`;
}

/**
 * The bookings as CSV (B11, ADR 0004): UTF-8 with BOM, so spreadsheets detect the encoding; `;`
 * and decimal comma in German, `,` and decimal point in English; CRLF line ends and quoting by
 * RFC 4180. The account column is left out for a user who cannot see the accounts.
 */
export function bookingsCsv({ language, showAccount, rows }: ExportTable): Buffer {
  const texts = EXPORT_TEXTS[language];
  const { separator, decimal } = FORMAT[language];
  const quote = (cell: string) =>
    cell.includes(separator) || /["\r\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
  const line = (cells: (string | null)[]) =>
    `${cells
      .filter((cell): cell is string => cell !== null)
      .map(quote)
      .join(separator)}\r\n`;

  const { columns } = texts;
  const header = line([
    columns.date,
    columns.goal,
    showAccount ? columns.account : null,
    columns.type,
    columns.amount,
    columns.note,
    columns.source,
    columns.createdBy,
  ]);
  const body = rows.map((row) =>
    line([
      row.bookingDate,
      text(row.goalName),
      showAccount ? text(row.accountName ?? '') : null,
      texts.types[row.type],
      amount(row, decimal),
      text(row.note ?? ''),
      texts.sources[row.source],
      text(row.createdByName ?? texts.deletedUser),
    ]),
  );
  return Buffer.from(`\uFEFF${header}${body.join('')}`, 'utf8');
}
