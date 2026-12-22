import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { type AdminOverview, ErrorCode, type MfaStatusResponse } from '@fintrack/shared';
import {
  LOG_URL,
  OVERVIEW_URL,
  STATUS_URL,
  USERS_URL,
  adminMe,
  adminOverview,
  openAdmin,
  readAgainNow,
  refuseAdmin,
} from '../../../testing/admin';
import { ENROLMENT, RECOVERY_CODES, mfaStatus } from '../../../testing/mfa';
import { noAnswer } from '../../../testing/offline';
import {
  LEVEL_1,
  answerCsrf,
  button,
  click,
  failWith,
  http,
  me,
  provideTestApp,
  settle,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { FakeWideQuery } from '../../../testing/wide-layout';
import { routes } from '../../app.routes';
import { APP_VERSION } from '../../core/about';
import { SessionService } from '../../core/auth/session.service';
import { provideFinTrackIcons } from '../../core/icons/fintrack-icons';
import { WIDE_LAYOUT_QUERY } from '../../core/layout/wide-layout';
import { Connectivity } from '../../core/network/connectivity';

const MFA = '/api/me/mfa';
const OFF = mfaStatus({ enabled: false, enabledAt: null, recoveryCodesLeft: 0 });

describe('S30 administration', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [provideTestApp({ routes }), provideFinTrackIcons()],
    }),
  );
  afterEach(() => {
    http().verify();
    vi.useRealTimers();
    document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove());
  });

  const page = (root: HTMLElement) => root.querySelector<HTMLElement>('.ft-page')!;
  const row = (root: HTMLElement, name: string) =>
    [...page(root).querySelectorAll('pn-list-row')].find(
      (item) => textOf(item.querySelector('.pn-row-title')) === name,
    )!;
  /** What stands below the title of a row, and beside it. */
  const details = (root: HTMLElement, name: string) =>
    ['sub', 'value'].map((part) => textOf(row(root, name).querySelector(`.pn-row-${part}`)));
  const banners = (root: HTMLElement) =>
    [...page(root).querySelectorAll('.pn-banner-title')].map(textOf);
  const title = (root: HTMLElement) =>
    root.querySelector<HTMLElement>(`ft-page-header :is(${LEVEL_1})`);

  function answer(status = mfaStatus(), overview = adminOverview()) {
    http().expectOne(MFA).flush(status);
    http().expectOne(OVERVIEW_URL).flush(overview);
  }

  async function open(
    status: MfaStatusResponse = mfaStatus(),
    user = adminMe(),
    overview: AdminOverview = adminOverview(),
  ) {
    const opened = await openAdmin('/admin', user);
    answer(status, overview);
    await opened.refresh();
    return opened;
  }

  describe('the way there', () => {
    const labels = (root: HTMLElement, bar: string) =>
      [...root.querySelectorAll(`${bar} button`)].map(textOf);

    it('is a row in More and an entry of the sidebar for the administrator', async () => {
      const { root, refresh } = await openAdmin('/more');
      const list = page(root).querySelectorAll('pn-list')[1]!;
      expect(textOf(list.querySelector('.pn-list-head'))).toBe('Manage');
      expect([...list.querySelectorAll('.pn-row-title')].map(textOf)).toEqual([
        'Household',
        'Administration',
      ]);
      const sidebar = labels(root, '.pn-sidebar');
      expect(sidebar.indexOf('Administration')).toBe(sidebar.indexOf('Household') + 1);
      expect(labels(root, '.pn-tabbar')).not.toContain('Administration');

      click(page(root), 'Administration');
      await refresh();
      answer();
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/admin');
      const entry = [...root.querySelectorAll('.pn-sidebar button')].find(
        (item) => textOf(item) === 'Administration',
      );
      expect(entry?.getAttribute('aria-current')).toBe('page');
    });

    it('is missing for everybody else, and follows the role', async () => {
      const { root, refresh } = await openAdmin('/more', me({}, 'en'));
      expect(textOf(root)).not.toContain('Administration');
      TestBed.inject(SessionService).updateUser(adminMe().user);
      await refresh();
      expect(textOf(page(root))).toContain('Administration');
      expect(labels(root, '.pn-sidebar')).toContain('Administration');
    });
  });

  it('has the users, the version, and the role with the sentence about the one administrator', async () => {
    const { root } = await open();
    expect(textOf(title(root))).toBe('Administration');
    expect([...page(root).querySelectorAll('.pn-row-title')].map(textOf)).toEqual([
      'Users',
      'Sign-up',
      'Status and configuration',
      'Log',
      `FinTrack ${APP_VERSION}`,
      'Transfer administrator role',
    ]);
    // The version leads nowhere.
    expect(page(root).querySelectorAll('button.pn-row')).toHaveLength(5);
    const role = [...page(root).querySelectorAll('pn-list')].at(-1)!;
    expect(textOf(role.querySelector('.pn-list-head'))).toBe('Role');
    expect(textOf(role.querySelector('.pn-list-foot'))).toContain(
      'There is exactly one administrator.',
    );
    expect(page(root).querySelector('pn-banner')).toBeNull();
  });

  it('speaks German', async () => {
    const { root } = await open(OFF, adminMe('de'));
    expect(textOf(page(root))).toContain('Sichere dein Benutzerkonto');
    expect(textOf(page(root))).toContain('Nutzer');
    expect(textOf(page(root))).toContain('Es gibt genau einen Administrator.');
  });

  it.each([
    ['users', 'Users', '/admin/users', USERS_URL],
    ['log', 'Log', '/admin/log', LOG_URL],
  ])('opens the %s', async (_, title, url, request) => {
    const { root, refresh } = await open();
    row(root, title).querySelector('button')!.click();
    await refresh();
    expect(TestBed.inject(Router).url).toBe(url);
    http().expectOne(request);
    http().match(USERS_URL);
  });

  it('opens the status', async () => {
    const { root, refresh } = await open();
    row(root, 'Status and configuration').querySelector('button')!.click();
    await refresh();
    expect(TestBed.inject(Router).url).toBe('/admin/status');
    http().match(STATUS_URL);
  });

  it.each([
    ['open', 0, 'Open'],
    ['invite', 0, 'Invite only'],
    ['invite', 2, 'Invite only · 2 open invitations'],
    ['closed', 1, 'Closed'],
  ] as const)(
    'says that sign-up is %s with %i invitations, and opens its page',
    async (registrationMode, openInvitations, text) => {
      const overview = adminOverview({ registrationMode, openInvitations });
      const { root, refresh } = await open(mfaStatus(), adminMe(), overview);
      expect(details(root, 'Sign-up')).toEqual([text, '']);
      row(root, 'Sign-up').querySelector('button')!.click();
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/admin/registration');
      http().match(() => true);
    },
  );

  it('takes the mode from the configuration while the overview is missing', async () => {
    const { root, refresh } = await openAdmin('/admin', adminMe(), { registrationMode: 'closed' });
    http().expectOne(MFA).flush(mfaStatus());
    failWith(OVERVIEW_URL, 500, ErrorCode.INTERNAL_ERROR);
    await refresh();
    expect(details(root, 'Sign-up')).toEqual(['Closed', '']);
  });

  it('leads back to More on the phone, and has no way back beside the sidebar', async () => {
    const wide = new FakeWideQuery(true);
    TestBed.overrideProvider(WIDE_LAYOUT_QUERY, { useValue: wide });
    const { root, refresh } = await open();
    const back = () => root.querySelector<HTMLElement>('ft-page-header button[aria-label="Back"]');
    expect(back()).toBeNull();
    wide.resize(false);
    await refresh();
    back()!.click();
    await refresh();
    expect(TestBed.inject(Router).url).toBe('/more');
  });

  it('offers to set the second factor up, and forgets the offer afterwards', async () => {
    const { root, refresh } = await open(OFF);
    const banner = () => page(root).querySelector('pn-banner');
    expect(textOf(banner())).toContain('Secure your user account');
    click(page(root), 'Set up');
    await refresh();
    const sheet = () => document.body.querySelector<HTMLElement>('.pn-sheet')!;
    typeInto(sheet(), 'currentPassword', 'my password 123');
    click(sheet(), 'Continue');
    await answerCsrf();
    http().expectOne('/api/me/mfa/enrolment').flush(ENROLMENT);
    await refresh();
    typeInto(sheet(), 'code', '123456');
    click(sheet(), 'Turn on');
    await settle();
    http().expectOne('/api/me/mfa/enrolment/confirm').flush({ recoveryCodes: RECOVERY_CODES });
    await refresh();
    answer();
    await refresh();
    expect(textOf(sheet())).toContain(RECOVERY_CODES[0]);
    click(sheet(), 'I have saved the codes');
    await refresh();
    expect(banner()).toBeNull();
    expect(document.activeElement).toBe(title(root));
  });

  describe('numbers and notes', () => {
    const STATUS = 'Status and configuration';
    const openWith = (overview: Partial<AdminOverview>, language: 'de' | 'en' = 'en') =>
      open(mfaStatus(), adminMe(language), adminOverview(overview));

    it.each([
      ['en', 'Users', 4, 0, '', '4'],
      ['en', 'Users', 4, 1, '1 deactivated', '4'],
      ['en', 'Users', 1200, 2, '2 deactivated', '1,200'],
      ['de', 'Nutzer', 1200, 1, '1 deaktiviert', '1.200'],
    ] as const)(
      'says how many users there are (%s, %s: %i, %i)',
      async (language, name, total, deactivated, below, beside) => {
        const { root } = await openWith({ users: { total, deactivated } }, language);
        expect(details(root, name)).toEqual([below, beside]);
      },
    );

    it('says that everything is fine', async () => {
      const { root } = await openWith({});
      expect(details(root, STATUS)).toEqual(['Everything is fine', '']);
      expect(row(root, STATUS).querySelector('pn-badge')).toBeNull();
      expect(banners(root)).toEqual([]);
    });

    it.each([
      ['en', STATUS, false, true, '1 note', 'neutral'],
      ['en', STATUS, true, false, '1 note', 'warning'],
      ['en', STATUS, true, true, '2 notes', 'warning'],
      ['de', 'Status und Konfiguration', false, true, '1 Hinweis', 'neutral'],
      ['de', 'Status und Konfiguration', true, true, '2 Hinweise', 'warning'],
    ] as const)(
      'counts the notes of the status (%s, %s, address %s, mail %s)',
      async (language, name, clientAddress, mailDisabled, text, tone) => {
        const { root } = await openWith({ notes: { clientAddress, mailDisabled } }, language);
        const badge = row(root, name).querySelector('pn-badge')!;
        expect(textOf(badge)).toBe(text);
        // Pane has no class for `neutral`, its default.
        expect(badge.classList.contains('pn-badge-warning')).toBe(tone === 'warning');
      },
    );

    it('warns above the second factor that the IP check has no effect, and leads there', async () => {
      const notes = { clientAddress: true, mailDisabled: false };
      const { root, refresh } = await open(OFF, adminMe(), adminOverview({ notes }));
      expect(banners(root)).toEqual(['IP check has no effect', 'Secure your user account']);
      expect(textOf(page(root).querySelector('pn-banner'))).toContain(
        'All requests come from the same address. Add your reverse proxy to TRUSTED_PROXIES.',
      );
      click(page(root), 'View');
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/admin/status');
      http().match(() => true);
    });

    it('keeps the way to the pages without the numbers, and tries again', async () => {
      const { root, refresh } = await openAdmin('/admin');
      http().expectOne(MFA).flush(OFF);
      failWith(OVERVIEW_URL, 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      expect(textOf(page(root))).toContain('Something went wrong.');
      expect(banners(root)).toContain('Secure your user account');
      expect(details(root, 'Users')).toEqual(['', '']);
      expect(details(root, STATUS)).toEqual(['', '']);
      button(root, 'Retry')!.focus();
      click(root, 'Retry');
      await refresh();
      answer(OFF, adminOverview({ users: { total: 3, deactivated: 0 } }));
      await refresh();
      expect(details(root, 'Users')).toEqual(['', '3']);
      expect(textOf(page(root))).not.toContain('Something went wrong.');
      expect(document.activeElement).toBe(title(root));
    });

    it('closes when the API says that the role is gone', async () => {
      const { root, refresh } = await open();
      readAgainNow();
      await refresh();
      http().expectOne(MFA).flush(mfaStatus());
      await refuseAdmin(OVERVIEW_URL, refresh);
      expect(textOf(page(root))).toContain('No access');
    });
  });

  describe('states', () => {
    it('loads quietly, and shows a skeleton after a second', async () => {
      const { root, refresh } = await openAdmin('/admin');
      expect(page(root).querySelector('[aria-busy="true"]')).not.toBeNull();
      expect(page(root).querySelector('pn-skeleton')).toBeNull();
      await vi.waitFor(
        async () => {
          await refresh();
          expect(page(root).querySelector('pn-skeleton')).not.toBeNull();
        },
        { timeout: 2500 },
      );
      answer();
    });

    it('says what went wrong, and tries again', async () => {
      const { root, refresh } = await openAdmin('/admin');
      failWith(MFA, 500, ErrorCode.INTERNAL_ERROR);
      http().expectOne(OVERVIEW_URL).flush(adminOverview());
      await refresh();
      expect(textOf(page(root))).toContain('Something went wrong.');
      button(root, 'Retry')!.focus();
      click(root, 'Retry');
      await refresh();
      answer();
      await refresh();
      expect(textOf(page(root))).toContain('Users');
      expect(document.activeElement).toBe(title(root));
    });

    it('is closed for everybody else, without a request', async () => {
      const { root } = await openAdmin('/admin', me({}, 'en'));
      expect(textOf(page(root))).toBe(
        'No access Only the administrator of this instance can see this page.',
      );
      http().expectNone(MFA);
      http().expectNone(OVERVIEW_URL);
    });

    it('closes at once when the role goes to somebody else', async () => {
      const { root, refresh } = await open();
      row(root, 'Users').querySelector('button')!.focus();
      TestBed.inject(SessionService).updateUser(me().user);
      await refresh();
      expect(textOf(page(root))).toContain('No access');
      expect(document.activeElement).toBe(title(root));
    });

    it('is not available offline', async () => {
      const { root, refresh } = await openAdmin('/admin');
      await noAnswer(OVERVIEW_URL);
      await noAnswer(MFA);
      await refresh();
      expect(textOf(page(root))).toContain('Not available offline');
      expect(textOf(page(root))).toContain('Administration is only available online.');
      click(page(root), 'Back');
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/');
      // The start page got an answer, so the app looks who is signed in.
      http().match('/api/auth/me');
    });

    it('stays when the connection goes, with the offline line', async () => {
      const { root, refresh } = await open();
      TestBed.inject(Connectivity).lost();
      await refresh();
      expect(textOf(page(root))).toContain('FinTrack can’t be reached');
      expect(textOf(page(root))).toContain('Users');
    });
  });
});
