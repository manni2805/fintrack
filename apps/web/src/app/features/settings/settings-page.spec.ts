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
