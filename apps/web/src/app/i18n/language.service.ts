import { DOCUMENT, Injectable, InjectionToken, inject, signal } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { PnI18n, type PnLang } from '@manni2805/pane';
import { firstValueFrom } from 'rxjs';

/** The languages of FinTrack; the same as Pane's. */
export type AppLang = PnLang;

export const APP_LANGS: readonly AppLang[] = ['de', 'en'];

/** The preferred language of the device (BCP 47 tag such as "de-AT"), if the browser reports one. */
export const DEVICE_LANGUAGE = new InjectionToken<string | undefined>('DEVICE_LANGUAGE', {
  providedIn: 'root',
  factory: () => {
    const navigator = inject(DOCUMENT).defaultView?.navigator;
    return navigator?.languages?.[0] ?? navigator?.language;
  },
});

/**
 * `localStorage` key of the language chosen on this device (i18n.md → Storage). Holds `de` or `en`;
 * not personal data.
 */
export const LANGUAGE_STORAGE_KEY = 'fintrack-lang';

/** The device storage for the chosen language, or `undefined` where the browser blocks it. */
export const LANGUAGE_STORAGE = new InjectionToken<Storage | undefined>('LANGUAGE_STORAGE', {
  providedIn: 'root',
  factory: () => {
    try {
      return inject(DOCUMENT).defaultView?.localStorage;
    } catch {
      return undefined;
    }
  },
});

/** The stored value if it is one of FinTrack's languages, otherwise `undefined`. */
export function storedLanguage(value: string | null | undefined): AppLang | undefined {
  return APP_LANGS.find((lang) => lang === value);
}

/** German for every German locale ("de", "de-AT", …), English for everything else. */
export function languageFromLocale(locale: string | undefined): AppLang {
  return locale?.toLowerCase().startsWith('de') ? 'de' : 'en';
}

/**
 * The active language of the app and its only writer. Switches Transloco (FinTrack's texts) and
 * Pane (its built-in texts, number formats and `<html lang>`) together, so they never disagree, and
 * remembers a choice on the device (`fintrack-lang`).
 *
 * Start order (i18n.md): the language chosen on this device, else the device language.
 * TODO(auth UI slice): after sign-in, `GET /api/auth/me` brings `user_preferences.language_code`,
 * which wins over the device: apply it in the app initializer once the session is known, and send
 * the device language with sign-up and setup. Open for the owner: whether the account language also
 * replaces the device choice (`use()`) or only applies for the session (as `apply()`), which keeps
 * the pages before sign-in in the device's choice on a shared device. Not built before the auth UI.
 */
@Injectable({ providedIn: 'root' })
export class LanguageService {
  private readonly transloco = inject(TranslocoService);
  private readonly pane = inject(PnI18n);
  private readonly deviceLanguage = inject(DEVICE_LANGUAGE);
  private readonly storage = inject(LANGUAGE_STORAGE);
  private readonly active = signal<AppLang>('en');

  readonly lang = this.active.asReadonly();

  /** Switches to a language the user chose and remembers it on this device. */
  use(lang: AppLang): void {
    this.apply(lang);
    this.store(lang);
  }

  /**
   * Starts in the language chosen on this device, else in the device language, and resolves once
   * its translations are loaded. The device language is not stored: only a choice is.
   */
  async useStartLanguage(): Promise<void> {
    const lang = this.stored() ?? languageFromLocale(this.deviceLanguage);
    this.apply(lang);
    await firstValueFrom(this.transloco.load(lang));
  }

  private apply(lang: AppLang): void {
    this.transloco.setActiveLang(lang);
    this.pane.setLang(lang);
    this.active.set(lang);
  }

  private stored(): AppLang | undefined {
    try {
      return storedLanguage(this.storage?.getItem(LANGUAGE_STORAGE_KEY));
    } catch {
      // Storage blocked: fall back to the device language.
      return undefined;
    }
  }

  private store(lang: AppLang): void {
    try {
      this.storage?.setItem(LANGUAGE_STORAGE_KEY, lang);
    } catch {
      // Storage full or blocked: the choice still applies for this visit.
    }
  }
}
