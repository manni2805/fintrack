import { inflateSync } from 'node:zlib';

/**
 * Reads the text back from a PDF that pdfkit wrote with embedded fonts, for tests: page by page,
 * one entry per text run (a cell line, a heading, a footer). It understands only what pdfkit
 * writes – indirect objects, Flate streams, Type0 fonts with a `ToUnicode` map and hex strings in
 * `TJ` – and is no general PDF parser.
 */
export interface PdfContent {
  /** The text runs of each page, in the order they are drawn. */
  pages: string[][];
  /** The PostScript names of the embedded fonts, without the subset tag. */
  fonts: string[];
}

interface PdfObject {
  dict: string;
  stream: Buffer | undefined;
}

function readObjects(pdf: Buffer): Map<number, PdfObject> {
  const text = pdf.toString('latin1');
  const objects = new Map<number, PdfObject>();
  for (const match of text.matchAll(/(\d+) 0 obj\n([\s\S]*?)\nendobj/g)) {
    const [, id = '', body = ''] = match;
    const start = body.indexOf('\nstream\n');
    if (start === -1) {
      objects.set(Number(id), { dict: body, stream: undefined });
      continue;
    }
    const dict = body.slice(0, start);
    const raw = Buffer.from(
      body.slice(start + '\nstream\n'.length, body.lastIndexOf('\nendstream')),
      'latin1',
    );
    const stream = dict.includes('/FlateDecode') ? inflateSync(raw) : raw;
    objects.set(Number(id), { dict, stream });
  }
  return objects;
}

const ref = (dict: string, key: string): number | undefined => {
  const match = new RegExp(`/${key} (\\d+) 0 R`).exec(dict);
  return match?.[1] === undefined ? undefined : Number(match[1]);
};

/** UTF-16BE hex (`<00e4>`) as a string. */
const utf16 = (hex: string) => Buffer.from(hex, 'hex').swap16().toString('utf16le');

/** The glyph ids of a `ToUnicode` map and their text (pdfkit writes `bfrange` with arrays). */
function toUnicode(cmap: string): Map<number, string> {
  const glyphs = new Map<number, string>();
  for (const [, start = '', values = ''] of cmap.matchAll(
    /<([0-9a-f]+)> <[0-9a-f]+> \[([^\]]*)\]/gi,
  )) {
    [...values.matchAll(/<([0-9a-f]*)>/gi)].forEach(([, hex = ''], index) => {
      glyphs.set(parseInt(start, 16) + index, utf16(hex));
    });
  }
  return glyphs;
}

export function pdfContent(pdf: Buffer): PdfContent {
  const objects = readObjects(pdf);
  const get = (id: number | undefined): PdfObject => {
    const object = id === undefined ? undefined : objects.get(id);
    if (object === undefined) throw new Error(`PDF object ${id} is missing`);
    return object;
  };
  const catalog = [...objects.values()].find(({ dict }) => dict.includes('/Type /Catalog'));
  const kids = /\/Kids \[([^\]]*)\]/.exec(get(ref(catalog?.dict ?? '', 'Pages')).dict)?.[1] ?? '';
  const pageIds = [...kids.matchAll(/(\d+) 0 R/g)].map(([, id]) => Number(id));

  const pages = pageIds.map((pageId) => {
    const page = get(pageId);
    const resources = get(ref(page.dict, 'Resources')).dict;
    const fontBlock = /\/Font <<([^>]*)>>/.exec(resources)?.[1] ?? '';
    const fonts = new Map(
      [...fontBlock.matchAll(/\/(\w+) (\d+) 0 R/g)].map(([, name = '', id]) => {
        const toUnicodeId = ref(get(Number(id)).dict, 'ToUnicode');
        const map =
          toUnicodeId === undefined
            ? new Map<number, string>()
            : toUnicode(get(toUnicodeId).stream?.toString('latin1') ?? '');
        return [name, map] as const;
      }),
    );
    const content = get(ref(page.dict, 'Contents')).stream?.toString('latin1') ?? '';
    const runs: string[] = [];
    let glyphs = new Map<number, string>();
    for (const [, font, array, single] of content.matchAll(
      /\/(\w+) [\d.]+ Tf|\[([^\]]*)\] TJ|<([0-9a-f]*)> Tj/gi,
    )) {
      if (font !== undefined) {
        glyphs = fonts.get(font) ?? new Map();
        continue;
      }
      const hex = [...(array ?? `<${single}>`).matchAll(/<([0-9a-f]*)>/gi)]
        .map(([, h]) => h)
        .join('');
      const ids = hex.match(/.{4}/g) ?? [];
      // A wrapped line ends with the space it broke at.
      runs.push(
        ids
          .map((id) => glyphs.get(parseInt(id, 16)) ?? '\uFFFD')
          .join('')
          .trimEnd(),
      );
    }
    return runs;
  });

  const fonts = [...objects.values()]
    .map(({ dict }) => /\/FontName \/[A-Z]{6}\+(\S+)/.exec(dict)?.[1])
    .filter((name): name is string => name !== undefined);
  return { pages, fonts };
}
