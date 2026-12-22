import { IntlMessageFormat, type PrimitiveType } from 'intl-messageformat';
import de from '../../apps/web/public/i18n/de.json' with { type: 'json' };
import en from '../../apps/web/public/i18n/en.json' with { type: 'json' };

export type Language = 'de' | 'en';

const LOCALES = { de: 'de-DE', en: 'en-GB' } as const;
const FILES: Record<Language, unknown> = { de, en };

/** The texts of the app in one language, from its translation files, and its amounts. */
export class Texts {
  constructor(readonly language: Language) {}

  /** A text by its key, e.g. `t('goal.cycle', { n: 2 })`. An unknown key is an error. */
  readonly t = (key: string, params: Record<string, PrimitiveType> = {}): string => {
    let text: unknown = FILES[this.language];
    for (const part of key.split('.')) text = (text as Record<string, unknown> | undefined)?.[part];
    if (typeof text !== 'string') throw new Error(`No text '${key}' in ${this.language}.json`);
    const message = new IntlMessageFormat(text, LOCALES[this.language], undefined, {
      ignoreTag: true,
    });
    return String(message.format(params));
  };

  /** `1.234,50 €` or `€1,234.50`. */
  readonly money = (cents: number): string =>
    new Intl.NumberFormat(LOCALES[this.language], { style: 'currency', currency: 'EUR' })
      .format(cents / 100)
      .replace('-', '−');

  /** An amount as a person types it: `1234,50` or `1234.50`. */
  readonly typed = (cents: number): string =>
    (cents / 100).toFixed(2).replace('.', this.language === 'de' ? ',' : '.');
}
