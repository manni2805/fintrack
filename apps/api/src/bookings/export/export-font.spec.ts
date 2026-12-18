import PDFDocument from 'pdfkit';
import { describe, expect, it } from 'vitest';
import { pdfContent } from '../../../test/pdf-text.js';
import { EXPORT_FONT_WEIGHTS, exportFonts } from './export-font.js';

async function pdfWith(draw: (pdf: PDFKit.PDFDocument) => void): Promise<Buffer> {
  const pdf = new PDFDocument({ size: 'A4' });
  const chunks: Buffer[] = [];
  pdf.on('data', (chunk: Buffer) => chunks.push(chunk));
  const finished = new Promise((resolve) => pdf.on('end', resolve));
  draw(pdf);
  pdf.end();
  await finished;
  return Buffer.concat(chunks);
}

describe('exportFonts', () => {
  it('gives every weight a PostScript name of its own', () => {
    const fonts = exportFonts();
    expect(EXPORT_FONT_WEIGHTS.map((weight) => fonts[weight].postscriptName)).toEqual([
      'Geist-Regular',
      'Geist-SemiBold',
    ]);
  });

  it('reads the font once', () => {
    expect(exportFonts()).toBe(exportFonts());
  });

  it('has the characters of amounts and German texts', () => {
    const { Regular } = exportFonts();
    // €, ß, ä, Ü, the minus sign, the no-break space and the German quotation marks.
    for (const code of [0x20ac, 0xdf, 0xe4, 0xdc, 0x2212, 0xa0, 0x201e, 0x201c]) {
      expect(Regular.hasGlyphForCodePoint(code), code.toString(16)).toBe(true);
    }
  });

  it('lacks the narrow no-break space, which the PDF replaces', () => {
    expect(exportFonts().Regular.hasGlyphForCodePoint(0x202f)).toBe(false);
  });

  it('embeds both weights in one document', async () => {
    const fonts = exportFonts();
    const pdf = await pdfWith((document) => {
      document.registerFont('regular', fonts.Regular as unknown as Buffer);
      document.registerFont('semibold', fonts.SemiBold as unknown as Buffer);
      document.font('regular').text('Sparziel Urlaub');
      document.font('semibold').text('Saldo');
    });
    const content = pdfContent(pdf);
    expect(content.pages).toEqual([['Sparziel Urlaub', 'Saldo']]);
    expect(content.fonts.sort()).toEqual(['Geist-Regular', 'Geist-SemiBold']);
  });
});
