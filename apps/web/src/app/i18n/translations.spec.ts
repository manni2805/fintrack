import { IntlMessageFormat } from 'intl-messageformat';
import de from '../../../public/i18n/de.json';
import en from '../../../public/i18n/en.json';

type Tree = Record<string, unknown>;

/** All leaf keys of a translation file as dotted paths, sorted. */
function keys(tree: Tree, prefix = ''): string[] {
  return Object.entries(tree)
    .flatMap(([key, value]) =>
      value !== null && typeof value === 'object'
        ? keys(value as Tree, `${prefix}${key}.`)
        : [`${prefix}${key}`],
    )
    .sort();
}

/** All texts of a translation file with their dotted paths. */
function leaves(tree: Tree): [string, string][] {
  return keys(tree).map((path) => [
    path,
    String(path.split('.').reduce<unknown>((node, key) => (node as Tree)[key], tree)),
  ]);
}

interface AstNode {
  type: number;
  value?: unknown;
  options?: Record<string, { value: AstNode[] }>;
  children?: AstNode[];
}

/** The ICU argument names of a message (`{n, plural, …}` → `n`), sorted and unique. */
function argumentsOf(text: string): string[] {
  const names = new Set<string>();
  const walk = (nodes: AstNode[]) => {
    for (const node of nodes) {
      // Literal (0) and `#` (7) carry no argument name.
      if (node.type !== 0 && node.type !== 7 && typeof node.value === 'string')
        names.add(node.value);
      for (const option of Object.values(node.options ?? {})) walk(option.value);
      walk(node.children ?? []);
    }
  };
  walk(new IntlMessageFormat(text, 'en-GB', undefined, { ignoreTag: true }).getAst() as AstNode[]);
  return [...names].sort();
}

describe('translation files', () => {
  it('have the same keys in German and English', () => {
    expect(keys(de)).toEqual(keys(en));
  });

  it.each([
    ['German', de, 'de-DE'],
    ['English', en, 'en-GB'],
  ])('are valid ICU messages in %s', (_, tree, locale) => {
    const invalid = leaves(tree).filter(([, text]) => {
      try {
        new IntlMessageFormat(text, locale, undefined, { ignoreTag: true });
        return false;
      } catch {
        return true;
      }
    });
    expect(invalid.map(([path]) => path)).toEqual([]);
  });

  it('use the same placeholders in German and English', () => {
    const placeholders = (tree: Tree) =>
      Object.fromEntries(leaves(tree).map(([path, text]) => [path, argumentsOf(text)]));
    expect(placeholders(de)).toEqual(placeholders(en));
  });

  it('have no empty texts', () => {
    const empty = (tree: Tree) =>
      keys(tree).filter(
        (path) => path.split('.').reduce<unknown>((node, key) => (node as Tree)[key], tree) === '',
      );
    expect(empty(de)).toEqual([]);
    expect(empty(en)).toEqual([]);
  });
});
