import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';
import de from '../../../../public/i18n/de.json';
import en from '../../../../public/i18n/en.json';
import { provideIcuTranspiler } from '../../i18n/icu-transpiler';
import { type AppLang, LanguageService } from '../../i18n/language.service';
import { translocoConfig } from '../../i18n/transloco-config';
import { SectionHeader } from './section-header';

@Component({
  imports: [SectionHeader],
  template: `<ft-section-header
    [title]="title()"
    [level]="level()"
    [showAll]="showAll()"
    [addLabel]="addLabel()"
    (showAllClick)="events.push('showAll')"
    (addClick)="events.push('add')"
  />`,
})
class Host {
  readonly title = signal('Goals coming due');
  readonly level = signal<2 | 3 | 4 | 5 | 6>(2);
  readonly showAll = signal<string | undefined>(undefined);
  readonly addLabel = signal<string | undefined>(undefined);
  readonly events: string[] = [];
}

describe('SectionHeader', () => {
  const render = async (lang: AppLang, change: (host: Host) => void = () => undefined) => {
    TestBed.configureTestingModule({
      imports: [
        Host,
        TranslocoTestingModule.forRoot({ langs: { de, en }, translocoConfig, preloadLangs: true }),
      ],
      providers: [provideIcuTranspiler()],
    });
    const language = TestBed.inject(LanguageService);
    language.use(lang);
    const fixture = TestBed.createComponent(Host);
    change(fixture.componentInstance);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    return {
      fixture,
      host: fixture.componentInstance,
      element,
      language,
      buttons: () => [...element.querySelectorAll('button')],
    };
  };

  afterEach(() => document.documentElement.setAttribute('lang', 'en'));

  describe('title', () => {
    it('is a level-2 heading by default', async () => {
      const { element } = await render('en');
      const headings = element.querySelectorAll('h1, h2, h3, h4, h5, h6, [role="heading"]');
      expect(headings).toHaveLength(1);
      expect(headings[0]!.tagName).toBe('H2');
      expect(headings[0]!.textContent?.trim()).toBe('Goals coming due');
    });

    it.each<2 | 3 | 4 | 5 | 6>([3, 4, 5, 6])('can be a level-%i heading', async (level) => {
      const { element } = await render('en', (host) => host.level.set(level));
      expect(element.querySelector(`h${level}`)?.textContent?.trim()).toBe('Goals coming due');
      expect(element.querySelectorAll('h1, h2, h3, h4, h5, h6')).toHaveLength(1);
    });

    it('has no action unless one is asked for', async () => {
      const { buttons } = await render('en');
      expect(buttons()).toHaveLength(0);
    });
  });

  describe('"Show all"', () => {
    it.each<[AppLang, string, string, string]>([
      ['en', 'savings goals', 'Show all', 'Show all savings goals'],
      ['de', 'Sparziele', 'Alle anzeigen', 'Alle anzeigen: Sparziele'],
    ])(
      '%s: a plain small button with a unique screen-reader label',
      async (lang, what, text, label) => {
        const { buttons } = await render(lang, (host) => host.showAll.set(what));
        const [button] = buttons();
        expect(buttons()).toHaveLength(1);
        expect(button!.textContent?.trim()).toBe(text);
        expect(button!.getAttribute('aria-label')).toBe(label);
        expect(button!.classList).toContain('pn-btn-plain');
        expect(button!.classList).toContain('pn-btn-sm');
        expect(button!.type).toBe('button');
      },
    );

    it.each<AppLang>(['en', 'de'])(
      '%s: the label starts with the visible text (WCAG 2.5.3)',
      async (lang) => {
        const { buttons } = await render(lang, (host) => host.showAll.set('x'));
        const [button] = buttons();
        expect(button!.getAttribute('aria-label')!.startsWith(button!.textContent!.trim())).toBe(
          true,
        );
      },
    );

    it('emits showAllClick', async () => {
      const { buttons, host } = await render('en', (h) => h.showAll.set('transactions'));
      buttons()[0]!.click();
      expect(host.events).toEqual(['showAll']);
    });

    it('follows a language switch', async () => {
      const { buttons, language, fixture, host } = await render('en', (h) =>
        h.showAll.set('transactions'),
      );
      language.use('de');
      host.showAll.set('Transaktionen');
      await fixture.whenStable();
      expect(buttons()[0]!.textContent?.trim()).toBe('Alle anzeigen');
      expect(buttons()[0]!.getAttribute('aria-label')).toBe('Alle anzeigen: Transaktionen');
    });
  });

  describe('"Add …"', () => {
    it('is a tinted small button with the given label', async () => {
      const { buttons } = await render('en', (host) => host.addLabel.set('Add savings rate'));
      const [button] = buttons();
      expect(buttons()).toHaveLength(1);
      expect(button!.textContent?.trim()).toBe('Add savings rate');
      expect(button!.getAttribute('aria-label')).toBeNull();
      expect(button!.classList).toContain('pn-btn-tinted');
      expect(button!.classList).toContain('pn-btn-sm');
      expect(button!.classList).not.toContain('pn-btn-filled');
    });

    it('emits addClick', async () => {
      const { buttons, host } = await render('en', (h) => h.addLabel.set('Add order'));
      buttons()[0]!.click();
      expect(host.events).toEqual(['add']);
    });
  });

  it('is reachable with the keyboard (native buttons)', async () => {
    const { buttons } = await render('en', (h) => h.showAll.set('transactions'));
    buttons()[0]!.focus();
    expect(document.activeElement).toBe(buttons()[0]);
  });
});
