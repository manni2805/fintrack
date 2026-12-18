import { describe, expect, it } from 'vitest';
import { bookingsCsv } from './csv.js';
import type { ExportRow } from './export-table.js';

const BOM = '\uFEFF';

const row = (values: Partial<ExportRow> = {}): ExportRow => ({
  bookingDate: '2026-05-04',
  goalName: 'Urlaub',
  accountName: 'Tagesgeld',
  type: 'in',
  amountCents: 123450,
  note: null,
  source: 'manual',
  createdByName: 'Anna',
  ...values,
});

/** The text of the file without the BOM, split into its lines. */
const lines = (csv: Buffer) => {
  const text = csv.toString('utf8');
  expect(text.startsWith(BOM)).toBe(true);
  return text.slice(1).split('\r\n');
};

describe('bookingsCsv', () => {
  it('writes German with a semicolon and a decimal comma', () => {
    const csv = bookingsCsv({ language: 'de', showAccount: true, rows: [row()] });
    expect(lines(csv)).toEqual([
      'Datum;Sparziel;Konto;Typ;Betrag;Notiz;Quelle;Von',
      '2026-05-04;Urlaub;Tagesgeld;Einzahlung;1234,50;;Von Hand;Anna',
      '',
    ]);
  });

  it('writes English with a comma and a decimal point', () => {
    const csv = bookingsCsv({
      language: 'en',
      showAccount: true,
      rows: [row({ type: 'out', amountCents: 5, source: 'rate', note: 'Gift' })],
    });
    expect(lines(csv)).toEqual([
      'Date,Savings goal,Account,Type,Amount,Note,Source,By',
      '2026-05-04,Urlaub,Tagesgeld,Withdrawal,-0.05,Gift,Savings rate,Anna',
      '',
    ]);
  });

  it('starts with a BOM and ends every line with CRLF', () => {
    const csv = bookingsCsv({ language: 'en', showAccount: true, rows: [row(), row()] });
    expect([...csv.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const text = csv.toString('utf8');
    expect(text.match(/\r\n/g)).toHaveLength(3);
    expect(text.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
  });

  it('writes amounts signed, with two decimals and without a thousands separator', () => {
    const csv = bookingsCsv({
      language: 'de',
      showAccount: false,
      rows: [
        row({ amountCents: 99_999_999_999 }),
        row({ type: 'out', amountCents: 100 }),
        row({ amountCents: 1 }),
      ],
    });
    expect(lines(csv).map((line) => line.split(';')[3])).toEqual([
      'Betrag',
      '999999999,99',
      '-1,00',
      '0,01',
      undefined,
    ]);
  });

  it('leaves the account column out when the user cannot see the accounts', () => {
    const csv = bookingsCsv({
      language: 'en',
      showAccount: false,
      rows: [row({ accountName: null })],
    });
    expect(lines(csv)).toEqual([
      'Date,Savings goal,Type,Amount,Note,Source,By',
      '2026-05-04,Urlaub,Deposit,1234.50,,Manual,Anna',
      '',
    ]);
  });

  it.each([
    ['de', 'Gelöschte Person'],
    ['en', 'Deleted user'],
  ] as const)('names a deleted user in %s', (language, name) => {
    const csv = bookingsCsv({ language, showAccount: false, rows: [row({ createdByName: null })] });
    expect(lines(csv)[1]?.endsWith(name)).toBe(true);
  });

  it('quotes cells with the separator, quotes or line breaks (RFC 4180)', () => {
    const csv = bookingsCsv({
      language: 'en',
      showAccount: true,
      rows: [row({ goalName: 'Car, new', accountName: 'The "best"', note: 'one\r\ntwo\nthree' })],
    });
    expect(csv.toString('utf8')).toContain(
      ',"Car, new","The ""best""",Deposit,1234.50,"one\r\ntwo\nthree",',
    );
  });

  it('does not quote a comma in German, where it is no separator', () => {
    const csv = bookingsCsv({
      language: 'de',
      showAccount: false,
      rows: [row({ goalName: 'Auto, neu', note: 'a;b' })],
    });
    expect(lines(csv)[1]).toBe('2026-05-04;Auto, neu;Einzahlung;1234,50;"a;b";Von Hand;Anna');
  });

  describe('formula injection', () => {
    it.each(['=1+2', '+1', '-1', '@SUM(A1)', '\tx', '\rx'])(
      'prefixes a text cell that starts with %j',
      (text) => {
        const csv = bookingsCsv({
          language: 'en',
          showAccount: true,
          rows: [row({ goalName: text, accountName: text, note: text, createdByName: text })],
        });
        const quoted = (value: string) =>
          /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
        const cell = quoted(`'${text}`);
        expect(csv.toString('utf8')).toContain(
          `2026-05-04,${cell},${cell},Deposit,1234.50,${cell},Manual,${cell}\r\n`,
        );
      },
    );

    it('never prefixes the amounts and dates the server writes', () => {
      const csv = bookingsCsv({
        language: 'de',
        showAccount: false,
        rows: [row({ type: 'out', amountCents: 1250 })],
      });
      expect(lines(csv)[1]).toBe('2026-05-04;Urlaub;Auszahlung;-12,50;;Von Hand;Anna');
      expect(csv.toString('utf8')).not.toContain("'-");
    });

    it('leaves text alone that only contains such a character later', () => {
      const csv = bookingsCsv({
        language: 'en',
        showAccount: false,
        rows: [row({ note: 'a=b-c+d@e' })],
      });
      expect(lines(csv)[1]).toContain(',a=b-c+d@e,');
    });
  });
});
