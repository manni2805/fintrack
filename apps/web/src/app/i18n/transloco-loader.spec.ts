import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TranslocoService, provideTransloco } from '@jsverse/transloco';
import { firstValueFrom } from 'rxjs';
import { LanguageService } from './language.service';
import { LazyIcuTranspiler, provideLazyIcuTranspiler } from './lazy-icu-transpiler';
import { translocoConfig } from './transloco-config';
import { TranslocoHttpLoader } from './transloco-loader';

const DAYS = '{n, plural, one {# day} other {# days}}';

describe('TranslocoHttpLoader', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideTransloco({ config: translocoConfig, loader: TranslocoHttpLoader }),
        provideLazyIcuTranspiler(),
      ],
    }),
  );

  const answer = (lang: string, texts: object) =>
    TestBed.inject(HttpTestingController).expectOne(`i18n/${lang}.json`).flush(texts);

  it('has the texts only once their ICU messages can be evaluated', async () => {
    const transloco = TestBed.inject(TranslocoService);
    const loaded = firstValueFrom(transloco.load('en'));
    answer('en', { days: DAYS });
    await loaded;
    transloco.setActiveLang('en');
    expect(transloco.translate('days', { n: 1234 })).toBe('1,234 days');
  });

  it('gives no texts when the evaluation cannot be loaded, as without the file', async () => {
    vi.spyOn(TestBed.inject(LazyIcuTranspiler), 'load').mockRejectedValue(new Error('offline'));
    const loaded = firstValueFrom(TestBed.inject(TranslocoHttpLoader).getTranslation('en'));
    answer('en', { days: DAYS });
    await expect(loaded).rejects.toThrow('offline');
  });

  it('uses the numbers of the language that was set before it was loaded', async () => {
    const start = TestBed.inject(LanguageService).useStartLanguage();
    TestBed.inject(LanguageService).use('de');
    for (const request of TestBed.inject(HttpTestingController).match(() => true)) {
      request.flush({ days: DAYS });
    }
    await start;
    await vi.waitFor(() =>
      expect(TestBed.inject(TranslocoService).translate('days', { n: 1234 })).toBe('1.234 days'),
    );
  });
});
