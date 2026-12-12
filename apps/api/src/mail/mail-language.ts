import { LANGUAGES, type Language } from '@fintrack/shared';

const isLanguage = (value: string): value is Language =>
  (LANGUAGES as readonly string[]).includes(value);

/**
 * The language of a mail (api.md → Language): the stored `user_preferences.language_code`, else
 * the best supported language of `Accept-Language`, else English. Ranges such as `de-DE` count as
 * their primary language; `q=0` excludes a language.
 */
export function mailLanguage(
  stored: string | null | undefined,
  acceptLanguage: string | undefined,
): Language {
  if (stored != null && isLanguage(stored)) return stored;
  const ranked = (acceptLanguage ?? '')
    .split(',')
    .map((part, index) => {
      const [range = '', ...params] = part.trim().split(';');
      const q = params.map((param) => /^\s*q=([01](?:\.\d{0,3})?)\s*$/i.exec(param)).find(Boolean);
      const weight = params.length === 0 ? 1 : q?.[1] === undefined ? 0 : Number(q[1]);
      return { language: range.trim().toLowerCase().split('-')[0] ?? '', weight, index };
    })
    .filter((entry) => entry.weight > 0 && isLanguage(entry.language))
    .sort((a, b) => b.weight - a.weight || a.index - b.index);
  const best = ranked[0]?.language;
  return best !== undefined && isLanguage(best) ? best : 'en';
}
