import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { PnSheet } from '@manni2805/pane/sheet';
import { offerInstall, onDevice } from '../../../testing/install';
import {
  MemoryStorage,
  button,
  click,
  http,
  openSignedIn,
  provideTestApp,
  settle,
  startSession,
  textOf,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { ReloginService } from '../../core/auth/relogin.service';
import { SessionService } from '../../core/auth/session.service';
import { CLOCK } from '../../core/clock';
import type { InstallDevice } from '../../core/install/install';
import { InstallPrompt } from '../../core/install/install-prompt';
import { LanguageService } from '../../i18n/language.service';
import { HouseholdNameSheet } from '../household/household-name-sheet';
import { INSTALL_STORAGE, INSTALL_STORAGE_KEY, OFFER_DELAY } from './install-offer';

const DAY = 24 * 60 * 60_000;

describe('B28 Install app', () => {
  let storage: MemoryStorage;
  let now: number;

  const setup = (device: Partial<InstallDevice> = {}) => {
    TestBed.configureTestingModule({
      providers: [
        ...provideTestApp({ routes }),
        onDevice(device),
        { provide: INSTALL_STORAGE, useValue: storage },
        { provide: OFFER_DELAY, useValue: 0 },
        { provide: CLOCK, useValue: () => new Date(now) },
      ],
    });
    TestBed.inject(InstallPrompt);
  };
  const sheet = () => document.querySelector<HTMLElement>('.pn-layer .pn-sheet');
  const shown = () => vi.waitFor(() => expect(sheet()).not.toBeNull());
  const gone = () => vi.waitFor(() => expect(sheet()).toBeNull());
  const inSheet = (name: string) => {
    const open = sheet();
    if (!open) throw new Error('no sheet');
    click(open, name);
  };
  const stored = () => storage.getItem(INSTALL_STORAGE_KEY);

  beforeEach(() => {
    storage = new MemoryStorage();
    now = Date.UTC(2026, 11, 22, 12);
  });
  afterEach(async () => {
    TestBed.inject(SessionService).endLocally();
    await gone();
    http().verify();
  });

  it('offers it on the overview after the sign-in, with the prompt of the browser', async () => {
    setup({ phone: true });
    const { prompt } = offerInstall('accepted');
    await openSignedIn('/');
    await shown();
    expect(textOf(sheet())).toContain('Install FinTrack');
    expect(textOf(sheet())).toContain('home screen');
    expect(prompt).not.toHaveBeenCalled();
    inSheet('Install app');
    expect(prompt).toHaveBeenCalledTimes(1);
    await gone();
    expect(stored()).toBe('never');
  });

  it('offers it as soon as the browser allows it', async () => {
    setup();
    const { refresh } = await openSignedIn('/');
    await settle();
    expect(sheet()).toBeNull();
    offerInstall();
    await refresh();
    await shown();
    expect(textOf(sheet())).toContain('on this computer');
  });

  it.each([
    ['“Later”', () => inSheet('Later')],
    [
      'the close button',
      () => sheet()?.querySelector<HTMLElement>('.pn-sheet-head button')?.click(),
    ],
    ['a no in the dialog of the browser', () => inSheet('Install app')],
  ])('comes back 14 days after %s', async (_, close) => {
    setup();
    offerInstall('dismissed');
    const { harness, refresh } = await openSignedIn('/');
    await shown();
    close();
    await gone();

    const again = async () => {
      await harness.navigateByUrl('/more');
      offerInstall();
      await harness.navigateByUrl('/');
      await refresh();
    };
    now += 14 * DAY - 1;
    await again();
    expect(sheet()).toBeNull();
    now += 1;
    await again();
    await shown();
  });

  it('counts as shown also when the app is closed while the sheet is open', async () => {
    setup();
    offerInstall();
    await openSignedIn('/');
    await shown();
    expect(Number(stored())).toBe(now + 14 * DAY);
  });

  it('gives the steps on an iPhone, and “Got it” ends the offer', async () => {
    setup({ ios: true, phone: true });
    await openSignedIn('/');
    await shown();
    expect(sheet()?.querySelectorAll('ol > li')).toHaveLength(3);
    expect(textOf(sheet())).toContain('Add to Home Screen');
    expect(button(sheet() as HTMLElement, 'Install app')).toBeUndefined();
    inSheet('Got it');
    await gone();
    expect(stored()).toBe('never');
  });

  it('is there in German', async () => {
    setup({ ios: true, phone: true });
    await openSignedIn('/more');
    TestBed.inject(LanguageService).use('de');
    await TestBed.inject(Router).navigateByUrl('/');
    await shown();
    expect(textOf(sheet())).toContain('FinTrack installieren');
    expect(textOf(sheet())).toContain('Zum Home-Bildschirm');
  });

  describe('is not offered', () => {
    const nothing = async () => {
      await settle(6);
      expect(sheet()).toBeNull();
      expect(stored()).toBeNull();
    };

    it('in the installed app', async () => {
      setup({ standalone: true, ios: true });
      offerInstall();
      await openSignedIn('/');
      await nothing();
    });

    it('in a browser that cannot install', async () => {
      setup();
      await openSignedIn('/');
      await nothing();
    });

    it('on other pages', async () => {
      setup({ ios: true });
      await openSignedIn('/more');
      await nothing();
    });

    it('before the sign-in', async () => {
      setup({ ios: true });
      await startSession();
      await TestBed.inject(Router).navigateByUrl('/');
      expect(TestBed.inject(Router).url).toBe('/welcome');
      await nothing();
    });

    it('when the device cannot remember the answer', async () => {
      setup({ ios: true });
      vi.spyOn(storage, 'setItem').mockImplementation(() => {
        throw new DOMException('blocked', 'QuotaExceededError');
      });
      await openSignedIn('/');
      await nothing();
    });

    it('on top of another sheet, but at the next visit of the overview', async () => {
      setup();
      const { harness, refresh } = await openSignedIn('/');
      const other = TestBed.inject(PnSheet).open(HouseholdNameSheet, {}, { title: 'Other' });
      await settle();
      offerInstall();
      await refresh();
      await settle(6);
      expect(document.querySelectorAll('.pn-layer .pn-sheet')).toHaveLength(1);
      expect(stored()).toBeNull();
      other.close();
      await gone();
      await harness.navigateByUrl('/more');
      await harness.navigateByUrl('/');
      await shown();
    });

    it('over D02', async () => {
      setup();
      const { refresh } = await openSignedIn('/');
      void TestBed.inject(ReloginService).handle();
      offerInstall();
      await refresh();
      await nothing();
    });
  });
});
