import { TestBed } from '@angular/core/testing';
import { TranslocoService, TranslocoTestingModule } from '@jsverse/transloco';
import { PN_ICON_PATHS, PnI18n } from '@manni2805/pane';
import de from '../../../../public/i18n/de.json';
import en from '../../../../public/i18n/en.json';
import { provideIcuTranspiler } from '../../i18n/icu-transpiler';
import { type AppLang, LanguageService } from '../../i18n/language.service';
import { translocoConfig } from '../../i18n/transloco-config';
import { LanguageSwitch } from './language-switch';

describe('LanguageSwitch', () => {
  const render = async (lang: AppLang) => {
    TestBed.configureTestingModule({
      imports: [
        LanguageSwitch,
        TranslocoTestingModule.forRoot({ langs: { de, en }, translocoConfig, preloadLangs: true }),
      ],
      providers: [provideIcuTranspiler()],
    });
    const language = TestBed.inject(LanguageService);
    language.use(lang);
    const fixture = TestBed.createComponent(LanguageSwitch);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const button = () => element.querySelector('button')!;
    return { fixture, element, button, language };
  };

  afterEach(() => document.documentElement.setAttribute('lang', 'en'));

  it.each<[AppLang, string, string]>([
    ['de', 'English', 'en'],
    ['en', 'Deutsch', 'de'],
  ])(
    'in %s: shows the other language in its own spelling, with its lang',
    async (lang, text, other) => {
      const { button, element } = await render(lang);
      expect(element.querySelectorAll('button')).toHaveLength(1);
      expect(button().textContent?.trim()).toBe(text);
      expect(button().getAttribute('lang')).toBe(other);
    },
  );

  it('is a plain Pane button with the globe icon', async () => {
    const { button } = await render('de');
    expect(button().classList).toContain('pn-btn');
    expect(button().classList).toContain('pn-btn-plain');
    expect(button().type).toBe('button');
    const icon = button().querySelector('svg');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
    expect(icon?.querySelector('path')?.getAttribute('d')).toBe(PN_ICON_PATHS.globe);
  });

  it('is named by its visible text (no aria-label, no tooltip)', async () => {
    const { button, element } = await render('de');
    expect(button().getAttribute('aria-label')).toBeNull();
    expect(element.querySelector('pn-tooltip')).toBeNull();
  });

  it('switches Transloco, Pane and <html lang> through LanguageService', async () => {
    const { button, fixture, language } = await render('de');
    const use = vi.spyOn(language, 'use');
    button().click();
    await fixture.whenStable();
    expect(use).toHaveBeenCalledExactlyOnceWith('en');
    expect(language.lang()).toBe('en');
    expect(TestBed.inject(TranslocoService).getActiveLang()).toBe('en');
    expect(TestBed.inject(PnI18n).lang()).toBe('en');
    expect(document.documentElement.lang).toBe('en');
  });

  it('then offers the way back', async () => {
    const { button, fixture } = await render('de');
    button().click();
    await fixture.whenStable();
    expect(button().textContent?.trim()).toBe('Deutsch');
    expect(button().getAttribute('lang')).toBe('de');
    button().click();
    await fixture.whenStable();
    expect(button().textContent?.trim()).toBe('English');
    expect(TestBed.inject(LanguageService).lang()).toBe('de');
  });

  it('follows a switch made elsewhere (S16)', async () => {
    const { button, fixture, language } = await render('de');
    language.use('en');
    await fixture.whenStable();
    expect(button().textContent?.trim()).toBe('Deutsch');
  });
});
