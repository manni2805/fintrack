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

describe('translation files', () => {
  it('have the same keys in German and English', () => {
    expect(keys(de)).toEqual(keys(en));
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
