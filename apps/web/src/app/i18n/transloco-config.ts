import type { TranslocoConfig } from '@jsverse/transloco';
import { APP_LANGS } from './language.service';

/** Transloco settings shared by the app and the tests. */
export const translocoConfig: Partial<TranslocoConfig> = {
  availableLangs: [...APP_LANGS],
  defaultLang: 'en',
  fallbackLang: 'en',
  reRenderOnLangChange: true,
};
