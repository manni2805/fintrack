import { TestBed } from '@angular/core/testing';
import { TranslocoService, TranslocoTestingModule } from '@jsverse/transloco';
import { PnI18n } from '@manni2805/pane';
import de from '../../../public/i18n/de.json';
import en from '../../../public/i18n/en.json';
import { DEVICE_LANGUAGE, LanguageService, languageFromLocale } from './language.service';
import { translocoConfig } from './transloco-config';

describe('languageFromLocale', () => {
  it.each(['de', 'de-DE', 'de-AT', 'de-CH', 'DE-de'])('chooses German for %s', (locale) => {
    expect(languageFromLocale(locale)).toBe('de');
  });

  it.each(['en', 'en-GB', 'en-US', 'fr-FR', 'nl', 'dk', '', undefined])(
    'chooses English for %s',
    (locale) => {
      expect(languageFromLocale(locale)).toBe('en');
    },
  );
});

describe('LanguageService', () => {
  const setup = (deviceLanguage: string | undefined) => {
    TestBed.configureTestingModule({
      imports: [
        TranslocoTestingModule.forRoot({
          langs: { de, en },
          translocoConfig,
          preloadLangs: true,
        }),
      ],
      providers: [{ provide: DEVICE_LANGUAGE, useValue: deviceLanguage }],
    });
    return {
      service: TestBed.inject(LanguageService),
      transloco: TestBed.inject(TranslocoService),
      pane: TestBed.inject(PnI18n),
    };
  };

  afterEach(() => document.documentElement.setAttribute('lang', 'en'));

  it('starts in German on a German device, for Transloco and Pane', async () => {
    const { service, transloco, pane } = setup('de-AT');
    await service.useDeviceLanguage();
    expect(service.lang()).toBe('de');
    expect(transloco.getActiveLang()).toBe('de');
    expect(pane.lang()).toBe('de');
    expect(document.documentElement.lang).toBe('de');
  });

  it('starts in English on any other device', async () => {
    const { service, transloco, pane } = setup('fr-FR');
    await service.useDeviceLanguage();
    expect(service.lang()).toBe('en');
    expect(transloco.getActiveLang()).toBe('en');
    expect(pane.lang()).toBe('en');
  });

  it('starts in English when the device reports no language', async () => {
    const { service } = setup(undefined);
    await service.useDeviceLanguage();
    expect(service.lang()).toBe('en');
  });

  it('switches Transloco and Pane together', () => {
    const { service, transloco, pane } = setup('en-GB');
    service.use('de');
    expect(transloco.getActiveLang()).toBe('de');
    expect(pane.lang()).toBe('de');
    expect(transloco.translate('common.save')).toBe('Speichern');
    service.use('en');
    expect(transloco.getActiveLang()).toBe('en');
    expect(pane.lang()).toBe('en');
    expect(transloco.translate('common.save')).toBe('Save');
  });
});

describe('DEVICE_LANGUAGE', () => {
  afterEach(() => vi.restoreAllMocks());

  it('reads the first preferred language of the browser', () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['de-DE', 'en-GB']);
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-GB');
    expect(TestBed.inject(DEVICE_LANGUAGE)).toBe('de-DE');
  });

  it('falls back to navigator.language when the list is empty', () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue([]);
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('de-CH');
    expect(TestBed.inject(DEVICE_LANGUAGE)).toBe('de-CH');
  });
});
