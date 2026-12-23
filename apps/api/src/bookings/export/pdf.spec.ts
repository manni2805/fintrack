import { describe, expect, it } from 'vitest';
import { pdfContent } from '../../../test/pdf-text.js';
import type { ExportFilter } from './export-format.js';
import type { ExportDocument, ExportRow } from './export-table.js';
import PDFDocument from 'pdfkit';
import { exportFonts } from './export-font.js';
import { CELL_TEXT, bookingsPdf } from './pdf.js';

const NBSP = '\u00A0';

const noFilter: ExportFilter = {
  years: [],
  months: [],
  accounts: [],
  goals: [],
  rateCount: 0,
  cycleNo: null,
  type: null,
};

const row = (values: Partial<ExportRow> = {}): ExportRow => ({
  bookingDate: '2026-05-04',
  goalName: 'Urlaub Südtirol',
  accountName: 'Tagesgeld',
  type: 'in',
  amountCents: 123450,
  note: null,
  source: 'manual',
  createdByName: 'Jürgen Groß',
  ...values,
});

const document = (values: Partial<ExportDocument> = {}): ExportDocument => ({
  language: 'de',
  showAccount: true,
  rows: [row()],
  householdName: 'Familie Müller',
  filter: noFilter,
  createdAt: new Date('2026-12-18T13:05:00Z'),
  timeZone: 'Europe/Berlin',
  ...values,
});

const GERMAN_HEADER = ['Datum', 'Sparziel', 'Konto', 'Typ', 'Betrag', 'Notiz', 'Quelle', 'Von'];

describe('bookingsPdf', () => {
  it('writes a PDF', async () => {
    const pdf = await bookingsPdf(document());
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(pdf.subarray(-6).toString('latin1')).toContain('%%EOF');
  });

  it('repeats the header row and numbers the pages on a German list over three pages', async () => {
    const rows = Array.from({ length: 150 }, (_, index) =>
      row({ type: index % 3 === 0 ? 'out' : 'in', amountCents: 100_000 + index }),
    );
    const { pages } = pdfContent(await bookingsPdf(document({ rows })));
    expect(pages.length).toBeGreaterThanOrEqual(3);
    pages.forEach((runs, index) => {
      expect(runs).toEqual(expect.arrayContaining(GERMAN_HEADER));
      expect(runs).toContain(`Seite ${index + 1} von ${pages.length}`);
    });
    const amounts = pages.flat().filter((run) => run.endsWith('€') && /^[+−]/.test(run));
    expect(amounts).toHaveLength(150);
  });

  it('keeps every line of text that wraps, also at the bottom of a page', async () => {
    // Rows of one, two and three lines put row ends at many heights of the pages.
    const note = 'Weihnachtsgeld für die Straße, eine etwas längere Notiz am Ende';
    const rows = Array.from({ length: 300 }, (_, index) =>
      row({
        note: index % 5 === 0 ? note : null,
        goalName: index % 3 === 0 ? `Ein Sparziel mit einem langen Namen ${index}` : 'Urlaub',
      }),
    );
    const runs = pdfContent(await bookingsPdf(document({ rows }))).pages.flat();
    expect(runs.filter((run) => run.endsWith('am Ende'))).toHaveLength(60);
    rows.forEach((_, index) => {
      if (index % 3 === 0) expect(runs).toContain(`Namen ${index}`);
    });
  });

  it('works around pdfkit losing the last line of a cell low on a page', async () => {
    // pdfkit 0.21 drops the last line of some wrapped cells in this table without CELL_TEXT.
    const pdf = new PDFDocument({
      size: 'A4',
      margins: { top: 48, bottom: 56, left: 40, right: 40 },
    });
    const chunks: Buffer[] = [];
    pdf.on('data', (chunk: Buffer) => chunks.push(chunk));
    const finished = new Promise((resolve) => pdf.on('end', resolve));
    pdf.registerFont('Geist', exportFonts().Regular as unknown as Buffer);
    pdf
      .font('Geist')
      .fontSize(16)
      .text('Transaktionen')
      .moveDown(0.3)
      .fontSize(9)
      .text('Jahr: 2026');
    pdf.text('Erstellt').moveDown(1.5);
    const note = 'Weihnachtsgeld für die Straße, eine etwas längere Notiz';
    const rows = Array.from({ length: 200 }, (_, index) => [
      '04.05.2026',
      index % 5 === 0 ? `${note} ${index}` : '',
    ]);
    pdf.table({
      columnStyles: [48, 90],
      rowStyles: { font: { src: 'Geist', size: 9 }, padding: [3, 3] },
      defaultStyle: { textOptions: CELL_TEXT },
      data: rows,
    });
    pdf.end();
    await finished;
    const text = pdfContent(Buffer.concat(chunks)).pages.flat().join('\n');
    rows.forEach((_, index) => {
      if (index % 5 === 0) expect(text).toContain(`Notiz ${index}`);
    });
  });

  it('starts with the title, the household, the filter and the moment', async () => {
    const { pages } = pdfContent(
      await bookingsPdf(document({ filter: { ...noFilter, years: [2026], type: 'in' } })),
    );
    expect(pages[0]?.slice(0, 3)).toEqual([
      'Transaktionen · Familie Müller',
      'Jahr: 2026 · Typ: Einzahlungen',
      'Erstellt am 18. Dezember 2026, 14:05 Uhr',
    ]);
  });

  it('names the untouched private household with its translated name', async () => {
    const { pages } = pdfContent(
      await bookingsPdf(document({ language: 'en', householdName: null })),
    );
    expect(pages[0]?.[0]).toBe('Transactions · Private');
    expect(pages[0]?.[1]).toBe('All transactions');
  });

  it('shows a booking like the app, with the amount signed', async () => {
    const { pages } = pdfContent(
      await bookingsPdf(
        document({
          rows: [row({ type: 'out', note: 'Reifen', source: 'rate', createdByName: null })],
        }),
      ),
    );
    expect(pages[0]).toEqual(
      expect.arrayContaining([
        '04.05.2026',
        'Urlaub Südtirol',
        'Tagesgeld',
        'Auszahlung',
        // Geist has no U+202F; its no-break space is as narrow.
        `−${NBSP}1.234,50${NBSP}€`,
        'Reifen',
        'Sparrate',
        'Gelöschte Person',
      ]),
    );
  });

  it('writes English with the English formats', async () => {
    const { pages } = pdfContent(
      await bookingsPdf(document({ language: 'en', rows: [row({ source: 'manual' })] })),
    );
    expect(pages[0]).toEqual(
      expect.arrayContaining([
        'Created on 18 December 2026, 14:05',
        'Date',
        'Savings goal',
        'Account',
        'Amount',
        'By',
        '04/05/2026',
        'Deposit',
        `+${NBSP}€1,234.50`,
        'Manual',
        'Page 1 of 1',
      ]),
    );
  });

  it('leaves the account column out when the user cannot see the accounts', async () => {
    const { pages } = pdfContent(
      await bookingsPdf(document({ showAccount: false, rows: [row({ accountName: null })] })),
    );
    expect(pages[0]).not.toContain('Konto');
    expect(pages[0]).toEqual(expect.arrayContaining(GERMAN_HEADER.filter((t) => t !== 'Konto')));
  });

  it('adds the totals: paid in, paid out and net', async () => {
    const { pages } = pdfContent(
      await bookingsPdf(
        document({
          language: 'en',
          rows: [
            row({ amountCents: 10_000 }),
            row({ amountCents: 2_550 }),
            row({ type: 'out', amountCents: 20_000 }),
          ],
        }),
      ),
    );
    const runs = pages.flat();
    const after = (label: string) => runs[runs.indexOf(label) + 1];
    expect(runs).toContain('3 transactions');
    expect(after('Paid in')).toBe('€125.50');
    expect(after('Paid out')).toBe('€200.00');
    expect(after('Net')).toBe('−€74.50');
  });

  it('says so when no booking matches', async () => {
    const { pages } = pdfContent(await bookingsPdf(document({ rows: [] })));
    expect(pages).toHaveLength(1);
    expect(pages[0]).toContain('Keine Transaktionen passen zum Filter.');
    expect(pages[0]).toContain('0 Transaktionen');
  });

  it('embeds Geist in two weights', async () => {
    const { fonts } = pdfContent(await bookingsPdf(document()));
    expect(new Set(fonts)).toEqual(new Set(['Geist-Regular', 'Geist-SemiBold']));
  });
});
