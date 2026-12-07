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

/** German for every German locale ("de", "de-AT", …), English for everything else. */
export function languageFromLocale(locale: string | undefined): AppLang {
  return locale?.toLowerCase().startsWith('de') ? 'de' : 'en';
}

/**
 * The active language of the app. Switches Transloco (FinTrack's texts) and Pane (its built-in
 * texts, number formats and `<html lang>`) together, so they never disagree.
 */
@Injectable({ providedIn: 'root' })
export class LanguageService {
  private readonly transloco = inject(TranslocoService);
  private readonly pane = inject(PnI18n);
  private readonly deviceLanguage = inject(DEVICE_LANGUAGE);
  private readonly active = signal<AppLang>('en');

  readonly lang = this.active.asReadonly();

  use(lang: AppLang): void {
    this.transloco.setActiveLang(lang);
    this.pane.setLang(lang);
    this.active.set(lang);
  }

  /** Starts in the device language and resolves once its translations are loaded. */
  async useDeviceLanguage(): Promise<void> {
    const lang = languageFromLocale(this.deviceLanguage);
    this.use(lang);
    await firstValueFrom(this.transloco.load(lang));
  }
}
