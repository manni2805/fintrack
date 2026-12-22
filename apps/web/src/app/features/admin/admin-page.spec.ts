import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ErrorCode, type MfaStatusResponse } from '@fintrack/shared';
import { LOG_URL, USERS_URL, adminMe, openAdmin } from '../../../testing/admin';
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
  const title = (root: HTMLElement) =>
    root.querySelector<HTMLElement>(`ft-page-header :is(${LEVEL_1})`);

  async function open(status: MfaStatusResponse = mfaStatus(), user = adminMe()) {
    const opened = await openAdmin('/admin', user);
    http().expectOne(MFA).flush(status);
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
      http().expectOne(MFA).flush(mfaStatus());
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
      'Log',
      `FinTrack ${APP_VERSION}`,
      'Transfer administrator role',
    ]);
    // The version leads nowhere.
    expect(page(root).querySelectorAll('button.pn-row')).toHaveLength(4);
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
    [...page(root).querySelectorAll<HTMLElement>('button.pn-row')]
      .find((row) => textOf(row.querySelector('.pn-row-title')) === title)!
      .click();
    await refresh();
    expect(TestBed.inject(Router).url).toBe(url);
    http().expectOne(request);
    http().match(USERS_URL);
  });

  it.each([
    ['open', 'Open'],
    ['invite', 'Invite only'],
    ['closed', 'Closed'],
  ] as const)('says that sign-up is %s, and opens its page', async (registrationMode, text) => {
    const { root, refresh } = await openAdmin('/admin', adminMe(), { registrationMode });
    http().expectOne(MFA).flush(mfaStatus());
    await refresh();
    const row = page(root).querySelectorAll<HTMLElement>('button.pn-row')[1]!;
    expect(['title', 'sub'].map((part) => textOf(row.querySelector(`.pn-row-${part}`)))).toEqual([
      'Sign-up',
      text,
    ]);
    row.click();
    await refresh();
    expect(TestBed.inject(Router).url).toBe('/admin/registration');
    http().match(() => true);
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
    http().expectOne(MFA).flush(mfaStatus());
    await refresh();
    expect(textOf(sheet())).toContain(RECOVERY_CODES[0]);
    click(sheet(), 'I have saved the codes');
    await refresh();
    expect(banner()).toBeNull();
    expect(document.activeElement).toBe(title(root));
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
      http().expectOne(MFA).flush(mfaStatus());
    });

    it('says what went wrong, and tries again', async () => {
      const { root, refresh } = await openAdmin('/admin');
      failWith(MFA, 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      expect(textOf(page(root))).toContain('Something went wrong.');
      button(root, 'Retry')!.focus();
      click(root, 'Retry');
      await refresh();
      http().expectOne(MFA).flush(mfaStatus());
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
    });

    it('closes at once when the role goes to somebody else', async () => {
      const { root, refresh } = await open();
      button(page(root), 'Users')?.focus();
      TestBed.inject(SessionService).updateUser(me().user);
      await refresh();
      expect(textOf(page(root))).toContain('No access');
      expect(document.activeElement).toBe(title(root));
    });

    it('is not available offline', async () => {
      const { root, refresh } = await openAdmin('/admin');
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
