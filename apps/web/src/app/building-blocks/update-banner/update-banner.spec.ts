import { TestBed } from '@angular/core/testing';
import { PnSheet } from '@manni2805/pane/sheet';
import {
  click,
  http,
  openSignedIn,
  provideTestApp,
  settle,
  textOf,
} from '../../../testing/test-app';
import { FakeUpdates } from '../../../testing/updates';
import { routes } from '../../app.routes';
import { AppUpdate } from '../../core/update/app-update';
import { HouseholdNameSheet } from '../../features/household/household-name-sheet';
import { LanguageService } from '../../i18n/language.service';

describe('the message about a new version', () => {
  let updates: FakeUpdates;

  beforeEach(() => {
    updates = new FakeUpdates();
    TestBed.configureTestingModule({
      providers: [...provideTestApp({ routes }), updates.providers],
    });
    // The root component listens from the start.
    TestBed.inject(AppUpdate);
  });
  afterEach(() => http().verify());

  const banner = (root: HTMLElement) => root.querySelector('ft-update-banner .pn-banner');
  const online = (is: boolean) => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(is);
    window.dispatchEvent(new Event(is ? 'online' : 'offline'));
  };

  it.each([
    ['en', 'A new version is ready', 'Reload'],
    ['de', 'Eine neue Version ist da', 'Neu laden'],
  ] as const)(
    'stands at the top of the page and reloads when asked (%s)',
    async (lang, title, label) => {
      const { root, refresh } = await openSignedIn('/more');
      TestBed.inject(LanguageService).use(lang);
      expect(banner(root)).toBeNull();
      updates.ready();
      await refresh();
      expect(textOf(banner(root))).toContain(title);
      expect(updates.reload).not.toHaveBeenCalled();
      click(root, label);
      expect(updates.reload).toHaveBeenCalledTimes(1);
    },
  );

  it('goes with “Later”, and the title of the page has the focus then', async () => {
    const { root, refresh } = await openSignedIn('/more');
    document.body.append(root);
    updates.ready();
    await refresh();
    click(root, 'Later');
    await vi.waitFor(() => expect(banner(root)).toBeNull());
    await refresh();
    expect(document.activeElement?.tagName).toBe('H1');
    expect(updates.reload).not.toHaveBeenCalled();
    root.remove();
  });

  it('says that the app has to be loaded again when its files are gone, without “Later”', async () => {
    const { root, refresh } = await openSignedIn('/more');
    updates.break();
    await refresh();
    expect(textOf(banner(root))).toContain('FinTrack is no longer complete on this device');
    expect(textOf(banner(root))).not.toContain('Later');
    click(root, 'Reload');
    expect(updates.reload).toHaveBeenCalledTimes(1);
  });

  it('leaves the place to the offline message, as a page has one banner', async () => {
    const { root, refresh } = await openSignedIn('/more');
    updates.ready();
    online(false);
    await refresh();
    expect(banner(root)).toBeNull();
    online(true);
    await refresh();
    expect(banner(root)).not.toBeNull();
    vi.restoreAllMocks();
  });

  it('waits while something typed on the page is not saved', async () => {
    const { root, refresh } = await openSignedIn('/profile', []);
    const name = root.querySelector<HTMLInputElement>('input[name="name"]');
    const type = async (value: string) => {
      if (!name) throw new Error('no name field');
      name.value = value;
      name.dispatchEvent(new Event('input', { bubbles: true }));
      await refresh();
    };
    await type('Test Us');
    updates.ready();
    await refresh();
    expect(banner(root)).toBeNull();
    await type('Test User');
    expect(banner(root)).not.toBeNull();
  });

  it('does not close an open sheet', async () => {
    const { root, refresh } = await openSignedIn('/more');
    const ref = TestBed.inject(PnSheet).open(HouseholdNameSheet, {}, { title: 'Sheet' });
    await settle();
    updates.ready();
    await refresh();
    TestBed.inject(AppUpdate).reload();
    expect(updates.reload).not.toHaveBeenCalled();
    ref.close();
    await vi.waitFor(() => expect(document.querySelector('.pn-layer')).toBeNull());
    click(root, 'Reload');
    expect(updates.reload).toHaveBeenCalledTimes(1);
  });

  it('is not shown on the pages before the sign-in, where input would be lost', async () => {
    const { root, refresh } = await openSignedIn('/reset-password#token=abc');
    updates.ready();
    await refresh();
    expect(root.querySelector('ft-page-header')).not.toBeNull();
    expect(root.querySelector('ft-update-banner')).toBeNull();
  });
});
