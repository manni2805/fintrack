import { TestBed } from '@angular/core/testing';
import { computed } from '@angular/core';
import {
  type Translation,
  type TranslocoLoader,
  TranslocoService,
  TranslocoTestingModule,
  provideTransloco,
} from '@jsverse/transloco';
import { Subject } from 'rxjs';
import { PnI18n } from '@manni2805/pane';
import de from '../../../public/i18n/de.json';
import en from '../../../public/i18n/en.json';
import {
  DEVICE_LANGUAGE,
  LANGUAGE_STORAGE,
  LANGUAGE_STORAGE_KEY,
  LanguageService,
  languageFromLocale,
  storedLanguage,
} from './language.service';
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

describe('storedLanguage', () => {
  it.each(['de', 'en'] as const)('accepts %s', (lang) => {
    expect(storedLanguage(lang)).toBe(lang);
  });

  it.each(['', 'DE', 'de-DE', 'fr', ' en', '"de"', 'null', null, undefined])(
    'ignores %j',
    (value) => {
      expect(storedLanguage(value)).toBeUndefined();
    },
  );
});

/** A `Storage` whose reads and writes fail, as in a browser that blocks site data. */
const blockedStorage = (): Storage =>
  ({
    getItem: () => {
      throw new DOMException('blocked', 'SecurityError');
    },
    setItem: () => {
      throw new DOMException('full', 'QuotaExceededError');
    },
    removeItem: () => undefined,
    clear: () => undefined,
    key: () => null,
    length: 0,
  }) satisfies Storage;

describe('LanguageService', () => {
  const setup = (
    deviceLanguage: string | undefined,
    options: { storage?: Storage | undefined } = {},
  ) => {
    TestBed.configureTestingModule({
      imports: [
        TranslocoTestingModule.forRoot({
          langs: { de, en },
          translocoConfig,
          preloadLangs: true,
        }),
      ],
      providers: [
        { provide: DEVICE_LANGUAGE, useValue: deviceLanguage },
        ...('storage' in options ? [{ provide: LANGUAGE_STORAGE, useValue: options.storage }] : []),
      ],
    });
    return {
      service: TestBed.inject(LanguageService),
      transloco: TestBed.inject(TranslocoService),
      pane: TestBed.inject(PnI18n),
    };
  };

  // Specs share the jsdom localStorage, and use() writes to it: start every test without a choice.
  beforeEach(() => localStorage.clear());

  afterEach(() => {
    document.documentElement.setAttribute('lang', 'en');
    localStorage.clear();
  });

  it('starts in German on a German device, for Transloco and Pane', async () => {
    const { service, transloco, pane } = setup('de-AT');
    await service.useStartLanguage();
    expect(service.lang()).toBe('de');
    expect(transloco.getActiveLang()).toBe('de');
    expect(pane.lang()).toBe('de');
    expect(document.documentElement.lang).toBe('de');
  });

  it('starts in English on any other device', async () => {
    const { service, transloco, pane } = setup('fr-FR');
    await service.useStartLanguage();
    expect(service.lang()).toBe('en');
    expect(transloco.getActiveLang()).toBe('en');
    expect(pane.lang()).toBe('en');
  });

  it('starts in English when the device reports no language', async () => {
    const { service } = setup(undefined);
    await service.useStartLanguage();
    expect(service.lang()).toBe('en');
  });

  describe('on the device (fintrack-lang, before sign-in)', () => {
    it('starts in the language chosen on this device, before the device language', async () => {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
      const { service, transloco, pane } = setup('de-DE');
      await service.useStartLanguage();
      expect(service.lang()).toBe('en');
      expect(transloco.getActiveLang()).toBe('en');
      expect(pane.lang()).toBe('en');
    });

    it('also the other way round', async () => {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, 'de');
      const { service } = setup('en-GB');
      await service.useStartLanguage();
      expect(service.lang()).toBe('de');
      expect(document.documentElement.lang).toBe('de');
    });

    it('stores a choice made with use()', () => {
      const { service } = setup('de-DE');
      service.use('en');
      expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('en');
      service.use('de');
      expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('de');
    });

    it('does not store the device language: only a choice is remembered', async () => {
      const { service } = setup('de-DE');
      await service.useStartLanguage();
      expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBeNull();
    });

    it.each(['fr', 'de-DE', '', '{"lang":"de"}'])(
      'ignores the invalid value %j and starts in the device language',
      async (value) => {
        localStorage.setItem(LANGUAGE_STORAGE_KEY, value);
        const { service } = setup('de-AT');
        await service.useStartLanguage();
        expect(service.lang()).toBe('de');
      },
    );

    it('starts in the device language when the storage cannot be read', async () => {
      const { service } = setup('de-DE', { storage: blockedStorage() });
      await service.useStartLanguage();
      expect(service.lang()).toBe('de');
    });

    it('still switches when the storage cannot be written (the choice holds for this visit)', () => {
      const { service, transloco } = setup('de-DE', { storage: blockedStorage() });
      expect(() => service.use('en')).not.toThrow();
      expect(service.lang()).toBe('en');
      expect(transloco.getActiveLang()).toBe('en');
    });

    it('works without any storage (blocked by the browser)', async () => {
      const { service } = setup('en-GB', { storage: undefined });
      await service.useStartLanguage();
      service.use('de');
      expect(service.lang()).toBe('de');
    });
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

describe('LANGUAGE_STORAGE', () => {
  afterEach(() => vi.restoreAllMocks());

  it("is the browser's localStorage", () => {
    expect(TestBed.inject(LANGUAGE_STORAGE)).toBe(localStorage);
  });

  it('is undefined when the browser refuses access to it', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    expect(TestBed.inject(LANGUAGE_STORAGE)).toBeUndefined();
  });
});

describe('LanguageService – account language (owner decision of 2026-12-09)', () => {
  const setup = (deviceLanguage: string) => {
    TestBed.configureTestingModule({
      imports: [
        TranslocoTestingModule.forRoot({ langs: { de, en }, translocoConfig, preloadLangs: true }),
      ],
      providers: [{ provide: DEVICE_LANGUAGE, useValue: deviceLanguage }],
    });
    return TestBed.inject(LanguageService);
  };

  beforeEach(() => localStorage.clear());
  afterEach(() => {
    document.documentElement.setAttribute('lang', 'en');
    localStorage.clear();
  });

  it('applies the account language to Transloco and Pane without storing it on the device', () => {
    const service = setup('en-GB');
    service.use('en');
    service.useAccountLanguage('de');
    expect(service.lang()).toBe('de');
    expect(TestBed.inject(TranslocoService).getActiveLang()).toBe('de');
    expect(TestBed.inject(PnI18n).lang()).toBe('de');
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('en');
  });

  it('keeps the device choice when the account has no language yet', () => {
    const service = setup('en-GB');
    service.use('de');
    service.useAccountLanguage('en');
    service.useAccountLanguage(null);
    expect(service.lang()).toBe('de');
  });

  it('returns to the device choice after sign-out, else to the device language', () => {
    const service = setup('de-DE');
    service.useAccountLanguage('en');
    service.useDeviceLanguage();
    expect(service.lang()).toBe('de');
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBeNull();
  });
});

describe('LanguageService – switching to a language that is not loaded yet', () => {
  /** A loader whose files arrive only when the test says so, as over a slow network. */
  class SlowLoader implements TranslocoLoader {
    static readonly files = { de: new Subject<Translation>(), en: new Subject<Translation>() };
    getTranslation(lang: 'de' | 'en') {
      return SlowLoader.files[lang];
    }
  }

  beforeEach(() => {
    localStorage.clear();
    SlowLoader.files.de = new Subject<Translation>();
    SlowLoader.files.en = new Subject<Translation>();
    TestBed.configureTestingModule({
      providers: [
        provideTransloco({ config: translocoConfig, loader: SlowLoader }),
        { provide: DEVICE_LANGUAGE, useValue: 'de-DE' },
      ],
    });
  });
  afterEach(() => {
    document.documentElement.setAttribute('lang', 'en');
    localStorage.clear();
  });

  const arrive = (lang: 'de' | 'en') => {
    SlowLoader.files[lang].next(lang === 'de' ? de : en);
    SlowLoader.files[lang].complete();
  };

  it('switches only once the texts are there, so translated labels never show keys', async () => {
    const service = TestBed.inject(LanguageService);
    const transloco = TestBed.inject(TranslocoService);
    const started = service.useStartLanguage();
    arrive('de');
    await started;
    const label = computed(() => {
      service.lang();
      return transloco.translate('nav.more');
    });
    expect(label()).toBe(de.nav.more);

    service.useAccountLanguage('en');
    expect(service.lang()).toBe('de');
    expect(label()).toBe(de.nav.more);

    arrive('en');
    expect(service.lang()).toBe('en');
    expect(TestBed.inject(PnI18n).lang()).toBe('en');
    expect(label()).toBe(en.nav.more);
  });

  it('keeps the last choice when an earlier one loads later', async () => {
    const service = TestBed.inject(LanguageService);
    const started = service.useStartLanguage();
    arrive('de');
    await started;
    service.useAccountLanguage('en');
    service.useDeviceLanguage();
    arrive('en');
    expect(service.lang()).toBe('de');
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
