import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { type Font, create } from 'fontkit';

/**
 * Geist from the pinned Pane package (OFL-1.1), so the PDF looks like the app (ADR 0016). Pane is a
 * development dependency of the API; the Dockerfile copies the font with the package manifest and
 * the licences into the image, without the Angular peers.
 */
const FONT_FILE = '@manni2805/pane/fonts/Geist-Variable.woff2';

/** The named instances of the variable font that the PDF uses. */
export const EXPORT_FONT_WEIGHTS = ['Regular', 'SemiBold'] as const;
export type ExportFontWeight = (typeof EXPORT_FONT_WEIGHTS)[number];

let fonts: Readonly<Record<ExportFontWeight, Font>> | undefined;

/**
 * The weights of Geist, read once. pdfkit tells fonts apart by their PostScript name, which every
 * instance of a variable font shares: it would draw every weight with the first one it saw. So each
 * instance gets a name of its own (`Geist-SemiBold`). Documents share the instances: pdfkit only
 * reads them and keeps the subset of the glyphs it embeds per document.
 */
export function exportFonts(): Readonly<Record<ExportFontWeight, Font>> {
  if (fonts === undefined) {
    const file = readFileSync(createRequire(import.meta.url).resolve(FONT_FILE));
    const instance = (weight: ExportFontWeight) => {
      const font = create(file).getVariation(weight);
      Object.defineProperty(font, 'postscriptName', { value: `Geist-${weight}` });
      return font;
    };
    fonts = { Regular: instance('Regular'), SemiBold: instance('SemiBold') };
  }
  return fonts;
}
