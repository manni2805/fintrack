import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import {
  type ApplicationConfig,
  inject,
  isDevMode,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideServiceWorker } from '@angular/service-worker';
import { provideTransloco } from '@jsverse/transloco';
import { routes } from './app.routes';
import { provideRouteFocus } from './building-blocks/page-focus/route-focus';
import { apiInterceptor } from './core/api/api.interceptor';
import { provideFinTrackIcons } from './core/icons/fintrack-icons';
import { InstallPrompt } from './core/install/install-prompt';
import { PushTap } from './core/push/push-tap';
import { provideAppRouter } from './core/routing/app-router';
import { offlineInterceptor } from './core/offline/offline.interceptor';
import { provideAppearance } from './core/theme/theme.service';
import { provideLazyIcuTranspiler } from './i18n/lazy-icu-transpiler';
import { LanguageService } from './i18n/language.service';
import { translocoConfig } from './i18n/transloco-config';
import { TranslocoHttpLoader } from './i18n/transloco-loader';

export const appConfig: ApplicationConfig = {
  providers: [
    // First: theme, accent and palette from the device cache before anything renders (E3).
    provideAppearance(),
    provideBrowserGlobalErrorListeners(),
    // The browser may offer the installation before anything is on the screen (B28).
    provideAppInitializer(() => void inject(InstallPrompt)),
    // The tap on a notification may come while the app is still starting (ADR 0031).
    provideAppInitializer(() => void inject(PushTap)),
    provideFinTrackIcons(),
    provideAppRouter(routes),
    // After a change of the page its title gets the focus (WCAG 2.4.3).
    provideRouteFocus(),
    // For /api: credentials, CSRF token, problem+json errors, re-login (E5); then what the device
    // keeps for reading without a connection (ADR 0028).
    provideHttpClient(withFetch(), withInterceptors([apiInterceptor, offlineInterceptor])),
    provideTransloco({
      config: { ...translocoConfig, prodMode: !isDevMode() },
      loader: TranslocoHttpLoader,
    }),
    provideLazyIcuTranspiler(),
    provideAppInitializer(() => inject(LanguageService).useStartLanguage()),
    // Production builds only: `ng serve` and development builds run without a service worker.
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
  ],
};
