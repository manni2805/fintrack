import { DOCUMENT, Injectable, InjectionToken, inject, signal } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { PnI18n, type PnLang } from '@manni2805/pane/core';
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
 * Start order (i18n.md): the language chosen on this device, else the device language. After
 * sign-in the account language (`user_preferences.language_code`) wins for the session only
 * (`useAccountLanguage()`): it never replaces the device choice (owner decision of 2026-12-09),
 * so on a shared device the pages before sign-in keep the device's choice, and sign-out returns to
 * it (`useDeviceLanguage()`). Setup and sign-up send the active language to the account.
 */
@Injectable({ providedIn: 'root' })
export class LanguageService {
  private readonly transloco = inject(TranslocoService);
  private readonly pane = inject(PnI18n);
  private readonly deviceLanguage = inject(DEVICE_LANGUAGE);
  private readonly storage = inject(LANGUAGE_STORAGE);
  private readonly active = signal<AppLang>('en');
  /** The language asked for last; a slower load of an earlier choice must not win. */
  private requested: AppLang = 'en';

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
    const lang = this.deviceChoice();
    this.switchTo(lang);
    await firstValueFrom(this.transloco.load(lang));
  }

  /**
   * The language of the signed-in account, for this session only: never stored on the device.
   * `null` (the account has not chosen yet) keeps the device's choice.
   */
  useAccountLanguage(lang: AppLang | null): void {
    this.apply(lang ?? this.deviceChoice());
  }

  /** Back to the language of this device, e.g. after sign-out. */
  useDeviceLanguage(): void {
    this.apply(this.deviceChoice());
  }

  private deviceChoice(): AppLang {
    return this.stored() ?? languageFromLocale(this.deviceLanguage);
  }

  /**
   * Switches once the language's texts are loaded, so nothing that reads `lang()` and translates
   * (navigation labels, segment options) caches keys of a language that is not there yet. If the
   * texts cannot be loaded (offline before the service worker has them), the language stays.
   */
  private apply(lang: AppLang): void {
    this.requested = lang;
    if (Object.keys(this.transloco.getTranslation(lang)).length > 0) {
      this.switchTo(lang);
      return;
    }
    this.transloco.load(lang).subscribe({
      next: () => {
        if (this.requested === lang) this.switchTo(lang);
      },
      error: () => undefined,
    });
  }

  private switchTo(lang: AppLang): void {
    this.requested = lang;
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
