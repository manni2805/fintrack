import { describe, expect, it } from 'vitest';
import { mailLanguage } from './mail-language.js';

describe('mailLanguage (api.md → Language)', () => {
  it('takes the stored language first', () => {
    expect(mailLanguage('de', 'en-GB,en;q=0.9')).toBe('de');
    expect(mailLanguage('en', 'de-DE')).toBe('en');
  });

  it.each([
    ['de-DE,de;q=0.9,en;q=0.8', 'de'],
    ['en-GB', 'en'],
    ['fr-FR,fr;q=0.9,de;q=0.5,en;q=0.4', 'de'],
    ['en;q=0.3, DE;q=0.7', 'de'],
    ['de;q=0, en', 'en'],
    ['*', 'en'],
    ['fr', 'en'],
    ['', 'en'],
    [undefined, 'en'],
    ['de;q=abc', 'en'],
  ])('falls back to Accept-Language %j → %s', (header, language) => {
    expect(mailLanguage(null, header)).toBe(language);
  });

  it('ignores a stored value that is not a language of the app', () => {
    expect(mailLanguage('fr', 'de')).toBe('de');
  });
});
