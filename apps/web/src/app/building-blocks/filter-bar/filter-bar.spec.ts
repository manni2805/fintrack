import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { PnMultiSelect, type PnSelectOption } from '@manni2805/pane';
import de from '../../../../public/i18n/de.json';
import en from '../../../../public/i18n/en.json';
import { provideIcuTranspiler } from '../../i18n/icu-transpiler';
import { type AppLang, LanguageService } from '../../i18n/language.service';
import { translocoConfig } from '../../i18n/transloco-config';
import { FilterBar } from './filter-bar';

const OPTIONS: PnSelectOption[] = [
  { value: 'a', label: 'A' },
  { value: 'b', label: 'B' },
];

/** S08's layout: the year always visible, month, account, goal and rate behind "Filters". */
@Component({
  imports: [FilterBar, PnMultiSelect],
  template: `
    <ft-filter-bar [count]="count()" [(expanded)]="expanded">
      <pn-multi-select ftFilterMain label="Year" [options]="options" />
      <pn-multi-select label="Month" [options]="options" />
      <pn-multi-select label="Account" [options]="options" />
      <pn-multi-select label="Savings goal" [options]="options" />
      <pn-multi-select label="Savings rate" [options]="options" />
    </ft-filter-bar>
  `,
})
class Host {
  readonly options = OPTIONS;
  readonly count = signal(0);
  readonly expanded = signal(false);
}

/**
 * The declarations of a selector in styles.css, outside any media query or inside the one whose
 * condition is given. jsdom lays out a fixed 1024 px viewport, so the narrow layout below 840 px is
 * checked on the rules themselves; the browser check covers 320, 390, 840 and 1200 px.
 */
function rule(selector: string, media?: string): CSSStyleDeclaration | undefined {
  for (const sheet of document.styleSheets) {
    for (const item of sheet.cssRules) {
      if (media === undefined && item instanceof CSSStyleRule && item.selectorText === selector) {
        return item.style;
      }
      if (media !== undefined && item instanceof CSSMediaRule && item.conditionText === media) {
        for (const inner of item.cssRules) {
          if (inner instanceof CSSStyleRule && inner.selectorText.split(/,\s*/).includes(selector))
            return inner.style;
        }
      }
    }
  }
  return undefined;
}

@Component({
  imports: [FilterBar],
  template: `
    <ft-filter-bar><span ftFilterMain>Year</span><span>Month</span></ft-filter-bar>
    <ft-filter-bar><span ftFilterMain>Year</span><span>Month</span></ft-filter-bar>
  `,
})
class TwoBars {}

describe('FilterBar', () => {
  const setup = (lang: AppLang) => {
    TestBed.configureTestingModule({
      imports: [
        Host,
        TwoBars,
        TranslocoTestingModule.forRoot({ langs: { de, en }, translocoConfig, preloadLangs: true }),
      ],
      providers: [provideIcuTranspiler()],
    });
    const language = TestBed.inject(LanguageService);
    language.use(lang);
    return language;
  };

  const render = async (lang: AppLang, change: (host: Host) => void = () => undefined) => {
    const language = setup(lang);
    const fixture = TestBed.createComponent(Host);
    change(fixture.componentInstance);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const toggle = () => element.querySelector<HTMLButtonElement>('.ft-filter-bar-toggle button')!;
    const panel = () => element.querySelector<HTMLElement>('.ft-filter-bar-more')!;
    const labels = (root: Element) =>
      [...root.querySelectorAll('pn-multi-select')].map((select) =>
        select.querySelector('.pn-field-label')?.textContent?.trim(),
      );
    const stable = () => fixture.whenStable();
    return {
      fixture,
      host: fixture.componentInstance,
      element,
      toggle,
      panel,
      labels,
      stable,
      language,
    };
  };

  afterEach(() => document.documentElement.setAttribute('lang', 'en'));

  describe('layout', () => {
    it('keeps the main filter (year) outside the collapsible part', async () => {
      const { element, panel, labels } = await render('en');
      expect(labels(element.querySelector('.ft-filter-bar-main')!)).toEqual(['Year']);
      expect(labels(panel())).toEqual(['Month', 'Account', 'Savings goal', 'Savings rate']);
    });

    it('below 840 px: year and button in one row, the other filters as a 2 × 2 grid', () => {
      expect(rule('.ft-filter-bar')?.gridTemplateColumns).toBe('minmax(0px, 1fr) auto');
      expect(rule('.ft-filter-bar-more')?.display).toBe('grid');
      expect(rule('.ft-filter-bar-more')?.gridColumn).toBe('1 / -1');
      expect(rule('.ft-filter-bar-more')?.gridTemplateColumns).toBe('repeat(2, minmax(0px, 1fr))');
      expect(rule('.ft-filter-bar-more.ft-filter-bar-collapsed')?.display).toBe('none');
    });

    it('from 840 px (jsdom: 1024 px): all filters open, three per row, no button', async () => {
      const { element, panel } = await render('en');
      expect(getComputedStyle(element.querySelector('ft-filter-bar')!).gridTemplateColumns).toBe(
        'repeat(3, minmax(0px, 1fr))',
      );
      expect(getComputedStyle(element.querySelector('.ft-filter-bar-toggle')!).display).toBe(
        'none',
      );
      // Collapsed or not: the filters are cells of the bar's grid.
      expect(panel().classList).toContain('ft-filter-bar-collapsed');
      expect(getComputedStyle(panel()).display).toBe('contents');
      expect(getComputedStyle(element.querySelector('.ft-filter-bar-main')!).display).toBe(
        'contents',
      );
    });

    it('from 1200 px: all filters in one row', () => {
      const wide = rule('.ft-filter-bar', '(min-width: 1200px)');
      expect(wide?.gridAutoFlow).toBe('column');
      expect(wide?.gridAutoColumns).toBe('minmax(0px, 1fr)');
    });
  });

  describe('the "Filters" button', () => {
    it('is a tinted Pane button (S08)', async () => {
      const { toggle } = await render('en');
      expect(toggle().classList).toContain('pn-btn');
      expect(toggle().classList).toContain('pn-btn-tinted');
      expect(toggle().type).toBe('button');
    });

    it.each<[AppLang, number, string, string]>([
      ['en', 0, 'Filters', 'Filters'],
      ['en', 1, 'Filters · 1', 'Filters · 1 active'],
      ['en', 3, 'Filters · 3', 'Filters · 3 active'],
      ['de', 0, 'Filter', 'Filter'],
      ['de', 1, 'Filter · 1', 'Filter · 1 aktiv'],
      ['de', 4, 'Filter · 4', 'Filter · 4 aktiv'],
    ])('in %s with %i active filters shows %j, named %j', async (lang, count, text, name) => {
      const { toggle } = await render(lang, (host) => host.count.set(count));
      expect(toggle().textContent?.trim()).toBe(text);
      expect(toggle().getAttribute('aria-label')).toBe(name);
      // WCAG 2.5.3: the name starts with the visible text.
      expect(toggle().getAttribute('aria-label')?.startsWith(text)).toBe(true);
    });

    it('follows the count and a language switch', async () => {
      const { toggle, host, stable, language } = await render('en');
      host.count.set(2);
      await stable();
      expect(toggle().textContent?.trim()).toBe('Filters · 2');
      language.use('de');
      await stable();
      expect(toggle().textContent?.trim()).toBe('Filter · 2');
    });
  });

  describe('expanding and collapsing (disclosure)', () => {
    it('starts collapsed: aria-expanded false, the other filters hidden below 840 px', async () => {
      const { toggle, panel } = await render('en');
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
      expect(panel().classList).toContain('ft-filter-bar-collapsed');
    });

    it('controls the panel with the other filters', async () => {
      const { toggle, panel } = await render('en');
      expect(panel().id).toMatch(/^ft-filter-bar-\d+$/);
      expect(toggle().getAttribute('aria-controls')).toBe(panel().id);
    });

    it('opens and closes on click and reports it through expanded', async () => {
      const { toggle, panel, host, stable } = await render('en');
      toggle().click();
      await stable();
      expect(toggle().getAttribute('aria-expanded')).toBe('true');
      expect(panel().classList).not.toContain('ft-filter-bar-collapsed');
      expect(host.expanded()).toBe(true);
      toggle().click();
      await stable();
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
      expect(host.expanded()).toBe(false);
    });

    it('can be opened by the page, e.g. to restore the state', async () => {
      const { toggle, panel } = await render('en', (host) => host.expanded.set(true));
      expect(toggle().getAttribute('aria-expanded')).toBe('true');
      expect(panel().classList).not.toContain('ft-filter-bar-collapsed');
    });

    it('is a native button, so Enter and Space toggle it (no own key handling)', async () => {
      const { toggle } = await render('en');
      expect(toggle().localName).toBe('button');
      expect(toggle().getAttribute('role')).toBeNull();
      expect(toggle().tabIndex).toBe(0);
    });

    it('gives every bar its own panel id', async () => {
      setup('en');
      const fixture = TestBed.createComponent(TwoBars);
      await fixture.whenStable();
      const element = fixture.nativeElement as HTMLElement;
      const ids = [...element.querySelectorAll('.ft-filter-bar-more')].map((panel) => panel.id);
      expect(new Set(ids).size).toBe(2);
      const controls = [...element.querySelectorAll('.ft-filter-bar-toggle button')].map((button) =>
        button.getAttribute('aria-controls'),
      );
      expect(controls).toEqual(ids);
    });
  });
});
