/** The part of `pg` that FinTrack uses itself; the package has no types of its own. */
declare module 'pg' {
  /** Parsers for the columns of one connection instead of the global ones. */
  export class TypeOverrides {
    setTypeParser(oid: number, parse: (text: string) => unknown): void;
  }
}
