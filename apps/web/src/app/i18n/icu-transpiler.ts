import { type EnvironmentProviders, Injectable } from '@angular/core';
import {
  type TranslocoTranspiler,
  type TranspileParams,
  provideTranslocoTranspiler,
} from '@jsverse/transloco';
import { IntlMessageFormat } from 'intl-messageformat';
import { formatMoney } from '../core/format/money';
import { languageFromLocale } from './language.service';

type Params = Record<string, unknown>;

/**
 * Evaluates the ICU messages of the translation files (`{name}`, `{n, plural, one {…} other {…}}`)
 * with FormatJS `intl-messageformat`, which interprets the parsed message instead of compiling it
 * to code: the CSP has no `'unsafe-eval'` (ADRs 0013, 0021), which rules out MessageFormat
 * compilers that use `new Function`, such as `@messageformat/core`.
 *
 * Numbers in `#` and plural rules follow Transloco's active language (`de-DE` / `en-GB`), set
 * through `onLangChanged`; the `lang` argument of `translate()` picks the file but not the number
 * and plural locale. `LanguageService` keeps Transloco and Pane on the same language. Tags are text.
 *
 * A parameter whose name ends in `Cents` is an amount in whole cents, as the API sends it in its
 * errors (ADR 0017), and is shown as money: `{maxCents}` → `80,00 €` / `€80.00`.
 */
@Injectable()
export class IcuTranspiler implements TranslocoTranspiler {
  /** English until Transloco reports the active language (`LanguageService` sets it at start). */
  private locale = toLocale('en');
  private readonly cache = new Map<string, IntlMessageFormat>();

  transpile({ value, params }: TranspileParams): unknown {
    if (typeof value !== 'string' || !value.includes('{')) return value;
    try {
      return this.format(value).format(this.amounts(params ?? {}));
    } catch {
      // A missing parameter or a broken message: show the text rather than break the page. The
      // translation tests make sure every message parses.
      return value;
    }
  }

  onLangChanged(lang: string): void {
    this.locale = toLocale(lang);
  }

  private amounts(params: Params): Params {
    return Object.fromEntries(
      Object.entries(params).map(([name, value]) => [
        name,
        name.endsWith('Cents') && typeof value === 'number'
          ? formatMoney(value, this.locale)
          : value,
      ]),
    );
  }

  private format(message: string): IntlMessageFormat {
    const id = `${this.locale}\u0000${message}`;
    let format = this.cache.get(id);
    if (!format) {
      format = new IntlMessageFormat(message, this.locale, undefined, { ignoreTag: true });
      this.cache.set(id, format);
    }
    return format;
  }
}

function toLocale(lang: string | undefined): string {
  return languageFromLocale(lang) === 'de' ? 'de-DE' : 'en-GB';
}

/** Lets Transloco evaluate ICU messages; add it next to `provideTransloco()`. */
export function provideIcuTranspiler(): EnvironmentProviders {
  return provideTranslocoTranspiler(IcuTranspiler);
}
