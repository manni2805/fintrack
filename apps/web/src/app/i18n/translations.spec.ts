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

  it('German: deleting the user account (B26) never says “Konto”, which S07 deletes too', () => {
    const note = de.auth.signInPage.note;
    const texts = [
      ...leaves(de.profile.deletion),
      ...Object.entries({ deleted: note.deleted, maybeDeleted: note.maybeDeleted }),
      ['LAST_INSTANCE_ADMIN', de.errors.code.LAST_INSTANCE_ADMIN],
    ];
    expect(texts.filter(([, text]) => /\bKonto/.test(text ?? ''))).toEqual([]);
    expect(de.profile.deletion.title).toBe('Benutzerkonto löschen');
  });

  it('let long words of titles break at a soft hyphen: no part is longer than 16 letters', () => {
    // Titles whose key does not say so: sheet titles of B30 and the words of the tax exemption.
    const titles = [
      'mfa.manage.newCodes',
      'exemption.order',
      'exemption.mode.single',
      'exemption.mode.joint',
    ];
    const long = [...leaves(de), ...leaves(en)]
      .filter(([path]) => /\.title$|Title$/.test(path) || titles.includes(path))
      // Not shown on a page: the first line of the downloaded file of recovery codes.
      .filter(([path]) => path !== 'mfa.recovery.fileTitle')
      .filter(([, text]) => text.split(/[\s\u00ad-]+/).some((part) => /\p{L}{17,}/u.test(part)));
    expect(long.map(([path]) => path)).toEqual([]);
  });

  it('keep soft hyphens out of the downloaded file of recovery codes', () => {
    expect(de.mfa.recovery.fileTitle).not.toContain('\u00ad');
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
