import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { PN_ICON_PATHS } from '@manni2805/pane';
import de from '../../../../public/i18n/de.json';
import en from '../../../../public/i18n/en.json';
import { provideIcuTranspiler } from '../../i18n/icu-transpiler';
import { type AppLang, LanguageService } from '../../i18n/language.service';
import { translocoConfig } from '../../i18n/transloco-config';
import {
  HouseholdSwitcher,
  type HouseholdSwitcherPlacement,
  type HouseholdView,
} from './household-switcher';

const PRIVATE: HouseholdView = {
  id: 'h-private',
  name: null,
  isPrivate: true,
  memberCount: 1,
  role: 'admin',
};
const SHARED: HouseholdView = {
  id: 'h-shared',
  name: 'Wir zwei',
  isPrivate: false,
  memberCount: 3,
  role: 'admin',
};
const GUEST: HouseholdView = {
  id: 'h-guest',
  name: 'Wohngemeinschaft',
  isPrivate: false,
  memberCount: 2,
  role: 'member',
};

@Component({
  imports: [HouseholdSwitcher],
  template: `<ft-household-switcher
    [households]="households()"
    [activeId]="activeId()"
    [placement]="placement()"
    [offline]="offline()"
    [canCreate]="canCreate()"
    (choose)="events.push('choose:' + $event)"
    (create)="events.push('create')"
    (opened)="events.push('opened')"
  />`,
})
class Host {
  readonly households = signal<readonly HouseholdView[]>([PRIVATE, SHARED, GUEST]);
  readonly activeId = signal('h-private');
  readonly placement = signal<HouseholdSwitcherPlacement>('title');
  readonly offline = signal(false);
  readonly canCreate = signal(true);
  readonly events: string[] = [];
}

/**
 * The declarations of a selector inside the media query with the given condition (jsdom lays out a
 * fixed 1024 px viewport; the browser check covers the other widths).
 */
function mediaRule(selector: string, media: string): CSSStyleDeclaration | undefined {
  for (const sheet of document.styleSheets) {
    for (const item of sheet.cssRules) {
      if (!(item instanceof CSSMediaRule) || item.conditionText !== media) continue;
      for (const inner of item.cssRules) {
        if (inner instanceof CSSStyleRule && inner.selectorText === selector) return inner.style;
      }
    }
  }
  return undefined;
}

describe('HouseholdSwitcher', () => {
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
    const stable = () => fixture.whenStable();
    const trigger = () =>
      element.querySelector<HTMLButtonElement>('ft-household-switcher > button')!;
    const sheet = () => document.querySelector<HTMLElement>('[role="dialog"]');
    const rows = () => [...(sheet()?.querySelectorAll<HTMLElement>('pn-list-row') ?? [])];
    const row = (title: string) =>
      rows().find((item) => item.querySelector('.pn-row-title')?.textContent?.trim() === title)!;
    const subtitles = () =>
      rows().map((item) => item.querySelector('.pn-row-sub')?.textContent?.trim());
    const actions = () => sheet()?.querySelector('.pn-sheet-actions');
    const createButton = () =>
      [...(actions()?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(
        (button) =>
          button.textContent?.trim() ===
          (lang === 'de' ? 'Haushalt erstellen' : 'Create household'),
      );
    const open = async () => {
      trigger().focus();
      trigger().click();
      await stable();
    };
    return {
      fixture,
      host: fixture.componentInstance,
      element,
      stable,
      trigger,
      sheet,
      rows,
      row,
      subtitles,
      actions,
      createButton,
      open,
      language,
    };
  };

  afterEach(() => {
    document.documentElement.setAttribute('lang', 'en');
    TestBed.resetTestingModule();
    document.querySelectorAll('[role="dialog"]').forEach((dialog) => dialog.remove());
  });

  describe('the active household', () => {
    it.each<[AppLang, string]>([
      ['en', 'Private'],
      ['de', 'Privat'],
    ])('shows the untouched private household in %s as %j', async (lang, name) => {
      const { trigger } = await render(lang);
      expect(trigger().textContent?.trim()).toBe(name);
    });

    it('shows the name of a shared household as entered (user data, not translated)', async () => {
      const { trigger } = await render('en', (host) => host.activeId.set('h-shared'));
      expect(trigger().textContent?.trim()).toBe('Wir zwei');
    });

    it('shows a renamed private household by its name', async () => {
      const { trigger } = await render('en', (host) =>
        host.households.set([{ ...PRIVATE, name: 'Mein Geld' }, SHARED]),
      );
      expect(trigger().textContent?.trim()).toBe('Mein Geld');
    });

    it('is a plain small Pane button with a decorative chevron ("Private ⌄", S01)', async () => {
      const { trigger } = await render('en');
      expect(trigger().classList).toContain('pn-btn');
      expect(trigger().classList).toContain('pn-btn-plain');
      expect(trigger().classList).toContain('pn-btn-sm');
      expect(trigger().type).toBe('button');
      const chevron = trigger().querySelector('svg');
      expect(chevron?.getAttribute('aria-hidden')).toBe('true');
      // Next to the label, where Pane centres it and a long name does not cut it off.
      expect(chevron?.closest('.pn-btn-label')).toBeNull();
      expect(chevron?.querySelector('path')?.getAttribute('d')).toBe(PN_ICON_PATHS['chevron-down']);
    });

    it.each<[AppLang, string]>([
      ['en', 'Private, switch household'],
      ['de', 'Privat, Haushalt wechseln'],
    ])('in %s is named %j: the visible name first (WCAG 2.5.3)', async (lang, name) => {
      const { trigger } = await render(lang);
      expect(trigger().getAttribute('aria-label')).toBe(name);
    });

    it('announces the sheet it opens', async () => {
      const { trigger, open } = await render('en');
      expect(trigger().getAttribute('aria-haspopup')).toBe('dialog');
      expect(trigger().getAttribute('aria-expanded')).toBe('false');
      await open();
      expect(trigger().getAttribute('aria-expanded')).toBe('true');
    });

    it('stays a button with a single household: the sheet still offers "Create household"', async () => {
      const { trigger, open, createButton } = await render('en', (host) =>
        host.households.set([PRIVATE]),
      );
      expect(trigger().localName).toBe('button');
      await open();
      expect(createButton()).toBeDefined();
    });
  });

  describe('placement (_foundations → Navigation)', () => {
    it('below the page title: hidden from 1200 px, where the sidebar shows it', async () => {
      const { element } = await render('en');
      const host = element.querySelector('ft-household-switcher')!;
      expect(host.classList).toContain('ft-household-switcher-title');
      expect(mediaRule('.ft-household-switcher-title', '(min-width: 1200px)')?.display).toBe(
        'none',
      );
      // jsdom's 1024 px viewport is the narrow rail: there it sits below the title.
      expect(getComputedStyle(host).display).not.toBe('none');
    });

    it('in the sidebar header: Pane hides it in the narrow rail (not the first element)', async () => {
      const { element } = await render('en', (host) => host.placement.set('sidebar'));
      const host = element.querySelector('ft-household-switcher')!;
      expect(host.classList).toContain('ft-household-switcher-sidebar');
      expect(host.classList).not.toContain('ft-household-switcher-title');
    });
  });

  describe('the sheet (B17)', () => {
    it('is closed until the button is pressed', async () => {
      const { sheet } = await render('en');
      expect(sheet()).toBeNull();
    });

    it.each<[AppLang, string]>([
      ['en', 'Switch household'],
      ['de', 'Haushalt wechseln'],
    ])('in %s opens as a Pane sheet titled %j', async (lang, title) => {
      const { sheet, open } = await render(lang);
      await open();
      expect(sheet()?.getAttribute('aria-modal')).toBe('true');
      expect(sheet()?.querySelector('.pn-sheet-title')?.textContent?.trim()).toBe(title);
    });

    it('lists every household with "Only for you" or "n members · Manager"', async () => {
      const { rows, subtitles, open } = await render('en');
      await open();
      expect(rows().map((row) => row.querySelector('.pn-row-title')?.textContent?.trim())).toEqual([
        'Private',
        'Wir zwei',
        'Wohngemeinschaft',
      ]);
      expect(subtitles()).toEqual(['Only for you', '3 members · Manager', '2 members']);
    });

    it('shows only the role while the member count is unknown (list not loaded yet)', async () => {
      const { subtitles, open } = await render('en', (host) =>
        host.households.set([
          PRIVATE,
          { ...SHARED, memberCount: null },
          { ...GUEST, memberCount: null },
        ]),
      );
      await open();
      expect(subtitles()).toEqual(['Only for you', 'Manager', 'Member']);
    });

    it('in German', async () => {
      const { subtitles, open } = await render('de');
      await open();
      expect(subtitles()).toEqual(['Nur für dich', '3 Mitglieder · Verwalter', '2 Mitglieder']);
    });

    it('marks the active household as selected with a tick (Pane ListRow)', async () => {
      const { row, open } = await render('en', (host) => host.activeId.set('h-shared'));
      await open();
      const active = row('Wir zwei').querySelector('.pn-row')!;
      expect(active.classList).toContain('pn-row-selected');
      expect(active.getAttribute('aria-current')).toBe('true');
      const tick = row('Wir zwei').querySelector('svg path')?.getAttribute('d');
      expect(tick).toBe(PN_ICON_PATHS.check);
      const other = row('Private').querySelector('.pn-row')!;
      expect(other.classList).not.toContain('pn-row-selected');
      expect(other.getAttribute('aria-current')).toBeNull();
      expect(row('Private').querySelector('svg')).toBeNull();
    });

    it('makes every row a button (keyboard and screen reader through Pane)', async () => {
      const { rows, open } = await render('en');
      await open();
      expect(rows().map((row) => row.querySelector('.pn-row')?.localName)).toEqual([
        'button',
        'button',
        'button',
      ]);
    });

    it('emits the chosen household id and closes', async () => {
      const { row, host, trigger, open, stable } = await render('en');
      await open();
      row('Wir zwei').querySelector<HTMLButtonElement>('button.pn-row')!.click();
      await stable();
      expect(host.events).toEqual(['opened', 'choose:h-shared']);
      expect(trigger().getAttribute('aria-expanded')).toBe('false');
    });

    it('emits nothing when the active household is chosen again, and closes', async () => {
      const { row, host, trigger, open, stable } = await render('en');
      await open();
      row('Private').querySelector<HTMLButtonElement>('button.pn-row')!.click();
      await stable();
      expect(host.events).toEqual(['opened']);
      expect(trigger().getAttribute('aria-expanded')).toBe('false');
    });

    it('closes on Escape and returns the focus to the button (Pane)', async () => {
      const { sheet, trigger, open, stable } = await render('en');
      await open();
      sheet()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await stable();
      expect(trigger().getAttribute('aria-expanded')).toBe('false');
      await vi.waitFor(() => expect(document.activeElement).toBe(trigger()));
    });

    it('offers "Create household" as a tinted lg block button that only emits', async () => {
      const { createButton, host, trigger, open, stable } = await render('en');
      await open();
      const button = createButton()!;
      expect(button.classList).toContain('pn-btn-tinted');
      expect(button.classList).toContain('pn-btn-lg');
      expect(button.classList).toContain('pn-btn-block');
      button.click();
      await stable();
      expect(host.events).toEqual(['opened', 'create']);
      expect(trigger().getAttribute('aria-expanded')).toBe('false');
    });

    it('leaves "Create household" out when the page does not offer it', async () => {
      const { createButton, actions, open } = await render('en', (host) =>
        host.canCreate.set(false),
      );
      await open();
      expect(createButton()).toBeUndefined();
      expect(actions()?.children.length ?? 0).toBe(0);
    });

    it('follows a language switch while open (declarative sheet)', async () => {
      const { sheet, subtitles, open, language, stable } = await render('en');
      await open();
      language.use('de');
      await stable();
      expect(sheet()?.querySelector('.pn-sheet-title')?.textContent?.trim()).toBe(
        'Haushalt wechseln',
      );
      expect(subtitles()[0]).toBe('Nur für dich');
    });
  });

  describe('offline (B17: switching needs a connection)', () => {
    it('shows the offline line first in the actions', async () => {
      const { actions, open } = await render('en', (host) => host.offline.set(true));
      await open();
      const line = actions()!.firstElementChild!;
      expect(line.classList).toContain('pn-sheet-offline');
      expect(line.textContent?.trim()).toBe(
        'You are offline. You can make changes again once you are online.',
      );
    });

    it('disables "Create household" and points it at the offline line', async () => {
      const { actions, createButton, open } = await render('en', (host) => host.offline.set(true));
      await open();
      const line = actions()!.querySelector('.pn-sheet-offline')!;
      expect(line.id).toMatch(/^ft-household-offline-\d+$/);
      expect(createButton()?.disabled).toBe(true);
      expect(createButton()?.getAttribute('aria-describedby')).toBe(line.id);
    });

    it('shows the rows as disabled rows that do not switch (Pane ListRow `disabled`)', async () => {
      const { rows, row, open, host, stable } = await render('en', (h) => h.offline.set(true));
      await open();
      expect(rows()).toHaveLength(3);
      for (const item of rows()) {
        expect(item.classList).toContain('pn-row-item-disabled');
        const button = item.querySelector<HTMLButtonElement>('button.pn-row')!;
        expect(button.disabled).toBe(true);
        expect(button.getAttribute('aria-disabled')).toBe('true');
      }
      expect(row('Private').querySelector('.pn-row')?.classList).toContain('pn-row-selected');
      row('Wir zwei').querySelector<HTMLButtonElement>('button')!.click();
      await stable();
      expect(host.events).toEqual(['opened']);
    });

    it('lets the rows switch again once online', async () => {
      const { rows, row, open, host, stable } = await render('en', (h) => h.offline.set(true));
      await open();
      host.offline.set(false);
      await stable();
      expect(rows().some((item) => item.classList.contains('pn-row-item-disabled'))).toBe(false);
      row('Wir zwei').querySelector<HTMLButtonElement>('button')!.click();
      await stable();
      expect(host.events).toEqual(['opened', 'choose:h-shared']);
    });
  });
});
