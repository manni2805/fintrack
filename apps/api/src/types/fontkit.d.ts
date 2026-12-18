/** The part of `fontkit` that FinTrack uses itself; the package has no types of its own. */
declare module 'fontkit' {
  export interface Font {
    readonly postscriptName: string;
    /** A named instance (`'Bold'`) or axis values (`{ wght: 700 }`) of a variable font. */
    getVariation(settings: string | Readonly<Record<string, number>>): Font;
    hasGlyphForCodePoint(codePoint: number): boolean;
  }

  export function create(buffer: Uint8Array, postscriptName?: string): Font;
}
