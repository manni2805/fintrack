import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  ErrorCode,
  type PreferencesResponse,
} from '@fintrack/shared';
import { PnToast } from '@manni2805/pane/toast';
import {
  LEVEL_1,
  MemoryStorage,
  answerCsrf,
  failWith,
  http,
  me,
  openSignedIn,
  provideTestApp,
  settle,
  textOf,
} from '../../../testing/test-app';
import { offerInstall, onDevice } from '../../../testing/install';
import { routes } from '../../app.routes';
import { INSTALL_DEVICE } from '../../core/install/install';
import { ReloginService } from '../../core/auth/relogin.service';
import { SessionService } from '../../core/auth/session.service';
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

  /**
   * E5: the PATCH of a choice answers 401, D02 opens and the same user signs in again. `GET
   * /api/auth/me` still has the old value; the replayed PATCH answers with the new one.
   */
  async function saveAcrossRelogin(
    refresh: () => Promise<void>,
    answer: PreferencesResponse,
  ): Promise<void> {
    await answerCsrf('old');
    failWith({ method: 'PATCH', url: '/api/me/preferences' }, 401, ErrorCode.UNAUTHENTICATED);
    await settle();
    const relogin = TestBed.inject(ReloginService);
    expect(relogin.open()).toBe(true);
    const signedIn = relogin.signIn('my password 123');
    await settle();
    http().expectOne('/api/auth/login').flush({ status: 'signedIn' });
    await answerCsrf('new');
    http().expectOne('/api/auth/me').flush(me({}, 'en'));
    await signedIn;
    await settle();
    http().expectOne({ method: 'PATCH', url: '/api/me/preferences' }).flush(answer);
    await refresh();
  }

  const preferences = (change: Partial<PreferencesResponse>): PreferencesResponse => ({
    activeHouseholdId: '22222222-2222-4222-8222-222222222222',
    theme: 'system',
    accent: 'petrol',
    palette: 'standard',
    language: 'en',
    notifications: DEFAULT_NOTIFICATION_PREFERENCES,
    pageViews: {},
    ...change,
  });

  it('keeps an accent chosen when the session had expired after signing in again (E5)', async () => {
    const { root, refresh } = await openSignedIn('/settings');
    root.querySelector<HTMLElement>('.pn-accent-opt[aria-label="Blue"]')?.click();
    await saveAcrossRelogin(refresh, preferences({ accent: 'blue' }));

    expect(TestBed.inject(ThemeService).appearance().accent).toBe('blue');
    expect(document.documentElement.getAttribute('data-accent')).toBe('blue');
    expect(TestBed.inject(SessionService).me()?.preferences.accent).toBe('blue');
    const checked = root.querySelector('.pn-accent-opt[aria-checked="true"]');
    expect(checked?.getAttribute('aria-label')).toBe('Blue');
  });

  it('keeps a language chosen when the session had expired after signing in again (E5)', async () => {
    const { root, refresh } = await openSignedIn('/settings');
    root.querySelector<HTMLElement>('[role="radio"][lang="de"]')?.click();
    await saveAcrossRelogin(refresh, preferences({ language: 'de' }));

    expect(TestBed.inject(LanguageService).lang()).toBe('de');
    expect(TestBed.inject(SessionService).me()?.preferences.language).toBe('de');
  });

  describe('the row “Install app”', () => {
    const row = (root: HTMLElement) =>
      [...root.querySelectorAll('pn-list-row')].find((r) => textOf(r).startsWith('Install app'));

    it('is there only where the browser can install FinTrack', async () => {
      TestBed.overrideProvider(INSTALL_DEVICE, onDevice());
      const { root, refresh } = await openSignedIn('/settings');
      expect(row(root)).toBeUndefined();
      offerInstall();
      await refresh();
      expect(textOf(row(root))).toBe('Install appOn this computer');
    });

    it('opens B28 at any time, also after the offer was declined for good', async () => {
      TestBed.overrideProvider(INSTALL_DEVICE, onDevice({ ios: true, phone: true }));
      const { root } = await openSignedIn('/settings');
      expect(textOf(row(root))).toBe('Install appOn the home screen');
      row(root)?.querySelector('button')?.click();
      await vi.waitFor(() =>
        expect(textOf(document.querySelector('.pn-layer .pn-sheet'))).toContain('Install FinTrack'),
      );
      TestBed.inject(SessionService).endLocally();
      await vi.waitFor(() => expect(document.querySelector('.pn-layer')).toBeNull());
    });
  });

  describe('a choice that could not be saved', () => {
    const PATCH = { method: 'PATCH', url: '/api/me/preferences' };
    async function choose() {
      const { root } = await openSignedIn('/settings');
      const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
      root.querySelector<HTMLElement>('.pn-accent-opt[aria-label="Blue"]')?.click();
      await answerCsrf();
      return toast;
    }

    it('says so', async () => {
      const toast = await choose();
      failWith(PATCH, 500, ErrorCode.INTERNAL_ERROR);
      await settle();
      expect(toast).toHaveBeenCalledExactlyOnceWith(expect.any(String), { tone: 'warning' });
    });

    it('says nothing after “Discard input”', async () => {
      const toast = await choose();
      failWith(PATCH, 401, ErrorCode.UNAUTHENTICATED);
      await settle();
      TestBed.inject(ReloginService).discard();
      await settle();
      expect(toast).not.toHaveBeenCalled();
    });

    it('says nothing when the session ends meanwhile', async () => {
      const toast = await choose();
      http().expectOne(PATCH);
      TestBed.inject(SessionService).endLocally();
      await settle();
      expect(toast).not.toHaveBeenCalled();
    });
  });

  it('heads every section with the same section header (level 2), not with labels or list headers', async () => {
    const { root } = await openSignedIn('/settings');
    const headers = [...root.querySelectorAll('pn-section-header')];
    expect(headers.map((header) => textOf(header))).toEqual([
      'Appearance',
      'Colours',
      'Language',
      'App',
      'About',
    ]);
    expect(headers.every((header) => header.querySelector('h2.t-title-2') !== null)).toBe(true);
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

  it('links the source code in About', async () => {
    const { root } = await openSignedIn('/settings');
    const links = [...root.querySelectorAll<HTMLAnchorElement>('a')].map((a) =>
      a.getAttribute('href'),
    );
    expect(links.some((href) => href?.startsWith('https://github.com/manni2805/fintrack'))).toBe(
      true,
    );
  });

  it.each([
    [
      'en',
      {
        '/licenses/fintrack.txt': 'Licence of FinTrack',
        '/licenses/3rdpartylicenses.txt': 'Licences of the npm packages',
        '/licenses/lucide.txt': 'Licence of the icons',
        '/licenses/geist.txt': 'Licence of the Geist typeface',
      },
    ],
    [
      'de',
      {
        '/licenses/fintrack.txt': 'Lizenz von FinTrack',
        '/licenses/3rdpartylicenses.txt': 'Lizenzen der npm-Pakete',
        '/licenses/lucide.txt': 'Lizenz der Icons',
        '/licenses/geist.txt': 'Lizenz der Schrift Geist',
      },
    ],
  ] as const)('links every licence text the web app serves (%s)', async (lang, licences) => {
    const { root, refresh } = await openSignedIn('/settings');
    TestBed.inject(LanguageService).use(lang);
    await refresh();
    const links = [...root.querySelectorAll<HTMLAnchorElement>('.ft-links a[href^="/licenses/"]')];
    expect(Object.fromEntries(links.map((a) => [a.getAttribute('href'), textOf(a)]))).toEqual(
      licences,
    );
  });
});
