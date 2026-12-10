import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import {
  LEVEL_1,
  MemoryStorage,
  answerCsrf,
  http,
  openSignedIn,
  provideTestApp,
  textOf,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { ThemeService } from '../../core/theme/theme.service';
import { LANGUAGE_STORAGE_KEY, LanguageService } from '../../i18n/language.service';

describe('S16 Settings', () => {
  let languageStorage: MemoryStorage;

  beforeEach(() => {
    languageStorage = new MemoryStorage();
    TestBed.configureTestingModule({ providers: provideTestApp({ routes, languageStorage }) });
  });
  afterEach(() => http().verify());

  it('opens from the Settings row of S14 More', async () => {
    const { root, refresh } = await openSignedIn('/more');
    const settings = [...root.querySelectorAll('pn-list-row')].find(
      (r) => textOf(r) === 'Settings',
    );
    settings?.querySelector('button')?.click();
    await refresh();
    expect(TestBed.inject(Router).url).toBe('/settings');
  });

  it('saves a language to the account and applies it without writing fintrack-lang', async () => {
    languageStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
    const { root, refresh } = await openSignedIn('/settings');
    expect(root.querySelectorAll(LEVEL_1)).toHaveLength(1);
    const deutsch = root.querySelector<HTMLElement>('[role="radio"][lang="de"]');
    expect(deutsch).not.toBeNull();
    deutsch?.click();
    await answerCsrf();
    const request = http().expectOne({ method: 'PATCH', url: '/api/me/preferences' });
    expect(request.request.body).toEqual({ language: 'de' });
    request.flush({
      activeHouseholdId: null,
      theme: 'system',
      accent: 'petrol',
      palette: 'standard',
      language: 'de',
    });
    await refresh();
    expect(TestBed.inject(LanguageService).lang()).toBe('de');
    expect(languageStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('en');
  });

  it('saves the theme to the account and applies it', async () => {
    const { root, refresh } = await openSignedIn('/settings');
    const dark = [...root.querySelectorAll<HTMLElement>('[role="radio"]')].find(
      (e) => textOf(e) === 'Dark',
    );
    dark?.click();
    await answerCsrf();
    const request = http().expectOne({ method: 'PATCH', url: '/api/me/preferences' });
    expect(request.request.body).toEqual({ theme: 'dark' });
    request.flush({
      activeHouseholdId: null,
      theme: 'dark',
      accent: 'petrol',
      palette: 'standard',
      language: 'en',
    });
    await refresh();
    expect(TestBed.inject(ThemeService).appearance().theme).toBe('dark');
  });

  it('heads every section with the same section header (level 2), not with labels or list headers', async () => {
    const { root } = await openSignedIn('/settings');
    const headers = [...root.querySelectorAll('ft-section-header')];
    expect(headers.map((header) => textOf(header))).toEqual([
      'Appearance',
      'Colours',
      'Language',
      'About',
    ]);
    expect(headers.every((header) => header.querySelector('h2.t-title-3') !== null)).toBe(true);
    // No second header style on the page: no field group labels, no visible list headers.
    expect(root.querySelector('.pn-field-label')).toBeNull();
    expect([...root.querySelectorAll('.pn-list-head')].every((head) => textOf(head) === '')).toBe(
      true,
    );
    // Each choice is named after its section for screen readers and keeps its hint.
    const groups = [...root.querySelectorAll('pn-segmented[role="radiogroup"]')];
    expect(groups.map((group) => group.getAttribute('aria-label'))).toEqual([
      'Appearance',
      'Language',
    ]);
    // …and its hint is read with it, as pn-field-group did before.
    expect(
      groups.map((group) =>
        textOf(root.querySelector('#' + (group.getAttribute('aria-describedby') ?? 'missing'))),
      ),
    ).toEqual([
      'System follows the setting of your device.',
      'On first start, the device language is used.',
    ]);
  });

  it.each([
    [
      'en',
      'FinTrack is free software under the AGPL-3.0-or-later: the source code of this version',
    ],
    ['de', 'FinTrack ist freie Software unter der AGPL-3.0-or-later: der Quellcode dieser Version'],
  ] as const)('names the licence AGPL-3.0-or-later in About (%s)', async (lang, text) => {
    const { root, refresh } = await openSignedIn('/settings');
    TestBed.inject(LanguageService).use(lang);
    await refresh();
    expect(textOf(root.querySelector('.ft-links'))).toContain(text);
  });

  it('links the source code and the licences in About', async () => {
    const { root } = await openSignedIn('/settings');
    const links = [...root.querySelectorAll<HTMLAnchorElement>('a')].map((a) =>
      a.getAttribute('href'),
    );
    expect(links.some((href) => href?.startsWith('https://github.com/manni2805/fintrack'))).toBe(
      true,
    );
    expect(links).toContain('/licenses/3rdpartylicenses.txt');
    expect(links).toContain('/licenses/lucide.txt');
  });
});
