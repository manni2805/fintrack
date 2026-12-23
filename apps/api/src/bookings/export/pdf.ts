import { EXPORT_TEXTS, exportText } from '@fintrack/shared';
import PDFDocument from 'pdfkit';
import { exportFonts } from './export-font.js';
import { calendarDate, createdAtLine, filterLine, money, signedMoney } from './export-format.js';
import type { ExportDocument } from './export-table.js';

const REGULAR = 'Geist-Regular';
const SEMIBOLD = 'Geist-SemiBold';
const MUTED = '#5c5c5c';
const RULE = '#c8c8c8';

/** A4 portrait in points; the footer sits in the bottom margin. */
const MARGINS = { top: 48, bottom: 56, left: 40, right: 40 };
const FOOTER_FROM_BOTTOM = 36;
const TABLE_FONT_SIZE = 8;

/**
 * Column widths in points, cell padding included; the note takes the rest of the 515 points. Date,
 * type, source and amounts up to `− 9.999.999,99 €` fit on one line; names, notes and larger
 * amounts wrap.
 */
const WIDTH = { date: 52, goal: 70, account: 62, type: 48, amount: 66, source: 50, createdBy: 70 };

/**
 * pdfkit 0.21 checks whether the next line of a cell fits with numbers rounded to 32 bits. Without
 * a gap the last line of a wrapped cell can be lost lower on a page, where the rounding is coarser;
 * this gap of 0.01 pt leaves room for it and is not visible.
 */
export const CELL_TEXT = { lineGap: 0.01 };

/**
 * Geist has no glyph for the narrow no-break space (U+202F) after the sign of an amount; its
 * no-break space is a quarter em, as narrow as U+202F is in other fonts.
 */
const pdfText = (text: string) => text.replaceAll('\u202F', '\u00A0');

/** Rows drawn between two turns of the event loop, so other requests are not held up. */
const ROWS_PER_TURN = 250;
const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));

/**
 * The bookings as a PDF (B11, ADR 0016): A4 portrait, title with the household, the filter line,
 * the moment, the table with the header row on every page, the totals, and “Page n of m” on every
 * page.
 *
 * The total of the footer is known only at the end. Keeping every page until then (pdfkit's
 * `bufferPages`) holds about 65 MB per 1,000 bookings, so the document is laid out twice instead:
 * once to count the pages, without output, and once for real, where each page is written out as
 * soon as the next one starts. The file itself (about 200 kB per 1,000 bookings) is kept in memory.
 */
export async function bookingsPdf(document: ExportDocument, signal?: AbortSignal): Promise<Buffer> {
  const pages = await render(document, null, signal);
  return render(document, pages, signal);
}

/** Lays the document out; with `pages`, writes it with the footers, else only counts its pages. */
async function render(document: ExportDocument, pages: null, signal?: AbortSignal): Promise<number>;
async function render(
  document: ExportDocument,
  pages: number,
  signal?: AbortSignal,
): Promise<Buffer>;
async function render(
  document: ExportDocument,
  pages: number | null,
  signal?: AbortSignal,
): Promise<number | Buffer> {
  const { language, showAccount, rows } = document;
  const texts = EXPORT_TEXTS[language];
  const pdf = new PDFDocument({
    size: 'A4',
    margins: MARGINS,
    autoFirstPage: false,
    // Nothing of the counting pass is kept, so it need not be compressed.
    compress: pages !== null,
    lang: language === 'de' ? 'de-DE' : 'en-GB',
    displayTitle: true,
    info: { Title: texts.title, Creator: 'FinTrack' },
  });
  const chunks: Buffer[] = [];
  pdf.on('data', (chunk: Buffer) => {
    if (pages !== null) chunks.push(chunk);
  });
  const finished = new Promise<void>((resolve, reject) => {
    pdf.on('end', resolve);
    pdf.on('error', reject);
  });

  // pdfkit takes a fontkit font as a source as well; its types only name files and buffers.
  const fonts = exportFonts();
  pdf.registerFont(REGULAR, fonts.Regular as unknown as Buffer);
  pdf.registerFont(SEMIBOLD, fonts.SemiBold as unknown as Buffer);

  let page = 0;
  pdf.on('pageAdded', () => (page += 1));
  /** “Page n of m” in the bottom margin of the current page, drawn when the page is complete. */
  const footer = () => {
    if (pages === null || page === 0) return;
    const { x, y } = pdf;
    // Text in the bottom margin would start a new page.
    const { bottom } = pdf.page.margins;
    pdf.page.margins.bottom = 0;
    pdf
      .font(REGULAR)
      .fontSize(TABLE_FONT_SIZE)
      .fillColor(MUTED)
      .text(
        exportText(texts.page, { n: page, count: pages }),
        MARGINS.left,
        pdf.page.height - FOOTER_FROM_BOTTOM,
        { width: pdf.page.width - MARGINS.left - MARGINS.right, align: 'right', lineBreak: false },
      )
      .fillColor('black');
    pdf.page.margins.bottom = bottom;
    pdf.x = x;
    pdf.y = y;
  };
  // Tables and text start their next page through the document's own addPage. Drawing the footer
  // just before keeps it last in the page's content; everything that continues on the next page
  // sets its font itself.
  const addPage = pdf.addPage.bind(pdf);
  pdf.addPage = (options) => {
    footer();
    return addPage(options);
  };
  pdf.addPage();

  const household = document.householdName ?? texts.privateHousehold;
  pdf
    .font(SEMIBOLD)
    .fontSize(16)
    .text(pdfText(`${texts.title} · ${household}`))
    .moveDown(0.3)
    .font(REGULAR)
    .fontSize(9)
    .fillColor(MUTED)
    .text(pdfText(filterLine(document.filter, language)))
    .text(createdAtLine(document.createdAt, language, document.timeZone))
    .fillColor('black')
    .moveDown(1.5);

  const { columns } = texts;
  // A table takes fonts from its columns, rows and cells only, not from `defaultStyle`.
  const header = { src: SEMIBOLD, size: TABLE_FONT_SIZE };
  const body = { src: REGULAR, size: TABLE_FONT_SIZE };
  const cells = [
    { text: columns.date, width: WIDTH.date },
    { text: columns.goal, width: WIDTH.goal },
    ...(showAccount ? [{ text: columns.account, width: WIDTH.account }] : []),
    { text: columns.type, width: WIDTH.type },
    { text: columns.amount, width: WIDTH.amount, right: true },
    { text: columns.note, width: '*' },
    { text: columns.source, width: WIDTH.source },
    { text: columns.createdBy, width: WIDTH.createdBy },
  ];
  if (rows.length === 0) {
    pdf.font(REGULAR).fontSize(TABLE_FONT_SIZE).text(texts.none);
  } else {
    const table = pdf.table({
      headerRows: 1,
      columnStyles: cells.map(({ width, right }) => ({
        width,
        align: { x: right === true ? 'right' : 'left', y: 'top' },
      })),
      rowStyles: (index) =>
        index === 0
          ? { font: header, border: [0, 0, 0.75, 0], padding: [4, 2] }
          : { font: body, border: [0, 0, 0.25, 0], borderColor: RULE, padding: [3, 2] },
      defaultStyle: { textOptions: CELL_TEXT },
    });
    table.row(cells.map(({ text }) => text));
    for (const [index, row] of rows.entries()) {
      if (index > 0 && index % ROWS_PER_TURN === 0) {
        await nextTurn();
        // A client that has gone needs no file; stopping frees the slot for the next PDF.
        signal?.throwIfAborted();
      }
      table.row(
        [
          calendarDate(row.bookingDate, language),
          row.goalName,
          ...(showAccount ? [row.accountName ?? ''] : []),
          texts.types[row.type],
          signedMoney(row.amountCents, row.type, language),
          row.note ?? '',
          texts.sources[row.source],
          row.createdByName ?? texts.deletedUser,
        ].map(pdfText),
      );
    }
    table.end();
  }

  // Integer cents: 10,000 bookings of at most €999,999,999.99 stay far below 2^53.
  const paidIn = rows.reduce((sum, row) => sum + (row.type === 'in' ? row.amountCents : 0), 0);
  const paidOut = rows.reduce((sum, row) => sum + (row.type === 'out' ? row.amountCents : 0), 0);
  const count = exportText(rows.length === 1 ? texts.count.one : texts.count.other, {
    n: rows.length,
  });
  const totalsWidth = 220;
  pdf.moveDown(1).table({
    position: { x: pdf.page.width - MARGINS.right - totalsWidth },
    maxWidth: totalsWidth,
    columnStyles: [{ width: totalsWidth - 100 }, { width: 100, align: { x: 'right', y: 'top' } }],
    rowStyles: (index) =>
      index === 3
        ? { font: { src: SEMIBOLD, size: 9 }, border: [0.75, 0, 0, 0], padding: [4, 3] }
        : { font: { src: REGULAR, size: 9 }, border: 0, padding: [2, 3] },
    defaultStyle: { textOptions: CELL_TEXT },
    data: [
      [count, ''],
      [texts.totals.paidIn, money(paidIn, language)],
      [texts.totals.paidOut, money(paidOut, language)],
      [texts.totals.net, money(paidIn - paidOut, language)],
    ].map((cells) => cells.map(pdfText)),
  });

  footer();
  pdf.end();
  await finished;
  return pages === null ? page : Buffer.concat(chunks);
}
