import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';
import de from '../../public/i18n/de.json';
import en from '../../public/i18n/en.json';
import { App } from './app';
import { translocoConfig } from './i18n/transloco-config';
import { LanguageService } from './i18n/language.service';

describe('App', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        App,
        TranslocoTestingModule.forRoot({
          langs: { de, en },
          translocoConfig: { ...translocoConfig, defaultLang: 'de' },
          preloadLangs: true,
        }),
      ],
    });
  });

  const render = async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  };

  it('renders a translated title', async () => {
    TestBed.inject(LanguageService).use('de');
    const { element } = await render();
    expect(element.querySelector('h1')?.textContent?.trim()).toBe('Übersicht');
  });

  it('renders a Pane button with a translated label', async () => {
    TestBed.inject(LanguageService).use('de');
    const { element } = await render();
    const button = element.querySelector('button');
    expect(button?.classList).toContain('pn-btn');
    expect(button?.textContent?.trim()).toBe('Anmelden');
  });

  it('re-renders in English after a language switch', async () => {
    const language = TestBed.inject(LanguageService);
    language.use('de');
    const { fixture, element } = await render();
    language.use('en');
    await fixture.whenStable();
    expect(element.querySelector('h1')?.textContent?.trim()).toBe('Overview');
    expect(element.querySelector('button')?.textContent?.trim()).toBe('Sign in');
  });

  it("injects no <style> element, so the CSP can stay style-src 'self' (ADR 0021)", async () => {
    TestBed.inject(LanguageService).use('de');
    const before = document.querySelectorAll('style').length;
    await render();
    expect(document.querySelectorAll('style').length).toBe(before);
  });
});
