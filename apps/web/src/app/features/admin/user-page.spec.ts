import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { type AdminUserInfo, ErrorCode } from '@fintrack/shared';
import { PnToast } from '@manni2805/pane/toast';
import {
  MIA_ID,
  MIA_URL,
  USERS_URL,
  adminMe,
  openAdmin,
  readAgainNow,
  refuseAdmin,
  sendChange,
  signInAgain,
  userInfo,
} from '../../../testing/admin';
import { USER_ID } from '../../../testing/households';
import { loadPages } from '../../../testing/load-pages';
import { showLoadingStates, withoutLoadingStates } from '../../../testing/loading-states';
import { noAnswer } from '../../../testing/offline';
import {
  LEVEL_1,
  button,
  click,
  failWith,
  focused,
  http,
  me,
  provideTestApp,
  settle,
  textOf,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { CLOCK } from '../../core/clock';
import { provideFinTrackIcons } from '../../core/icons/fintrack-icons';
import { Connectivity } from '../../core/network/connectivity';

const NOW = new Date(2026, 11, 21, 12, 0);
const PAGE = `/admin/users/${MIA_ID}`;
const DEACTIVATED = userInfo({ deactivated: true, sessionCount: 0 });

describe('S32 user', () => {
  loadPages(routes, 'admin/users', 'admin/users/:userId');
  withoutLoadingStates();
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [
        provideTestApp({ routes }),
        provideFinTrackIcons(),
        { provide: CLOCK, useValue: () => NOW },
      ],
    }),
  );
  afterEach(() => {
    http().verify();
    vi.restoreAllMocks();
    document.body.querySelectorAll('pn-dialog-host, .pn-sheet').forEach((e) => e.remove());
  });

  const page = (root: HTMLElement) => root.querySelector<HTMLElement>('.ft-page')!;
  const title = (root: HTMLElement) =>
    root.querySelector<HTMLElement>(`ft-page-header :is(${LEVEL_1})`);
  const dialog = () => document.body.querySelector<HTMLElement>('.pn-dialog');
  const facts = (root: HTMLElement) =>
    Object.fromEntries(
      [...root.querySelectorAll('.ft-page pn-list')[0]!.querySelectorAll('.pn-row')].map((row) => [
        textOf(row.querySelector('.pn-row-title')),
        textOf(row.querySelector('.pn-row-value')),
      ]),
    );
  /** A row that can be clicked. */
  const row = (root: HTMLElement, name: string) =>
    [...root.querySelectorAll<HTMLButtonElement>('button.pn-row')].find(
      (each) => textOf(each.querySelector('.pn-row-title')) === name,
    );
  const failure = (root: HTMLElement) =>
    root.querySelector<HTMLElement>('.ft-page pn-banner .pn-banner-danger, .ft-page pn-banner');

  async function open(user: AdminUserInfo = userInfo(), language: 'de' | 'en' = 'en') {
    const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
    const opened = await openAdmin(PAGE, adminMe(language));
    http().expectOne(MIA_URL).flush(user);
    await opened.refresh();
    const { root, refresh } = opened;
    /** Presses, confirms where there is a question, and lets the request go out. */
    const press = async (name: string, confirm?: string) => {
      const target = row(root, name) ?? button(root, name)!;
      target.focus();
      target.click();
      await refresh();
      if (confirm) {
        click(dialog()!, confirm);
        await refresh();
      }
      await sendChange();
    };
    const succeed = async (path: string, after: AdminUserInfo) => {
      http()
        .expectOne({ method: 'POST', url: `${MIA_URL}/${path}` })
        .flush(null, { status: 204, statusText: 'No Content' });
      await refresh();
      http().expectOne(MIA_URL).flush(after);
      await refresh();
    };
    return { ...opened, toast, press, succeed };
  }

  it('shows the person and the state of the account', async () => {
    const { root } = await open(
      userInfo({ lastSignInAt: new Date(2026, 11, 21, 4, 21).toISOString(), mfaEnabled: true }),
    );
    expect(textOf(title(root))).toBe('Users');
    expect(textOf(root.querySelector('.ft-page h2'))).toBe('Mia Kraus');
    expect(textOf(root.querySelector('.ft-member-head'))).toContain('mia@example.com');
    expect(facts(root)).toEqual({
      Created: '25 February 2025',
      'Last sign-in': 'Today, 04:21',
      'Sign-in method': 'Password',
      'Two-factor sign-in': 'On',
      'Signed-in devices': '3',
      Households: '2',
    });
    expect(textOf(page(root))).toContain('You don’t see this person’s financial data.');
  });

  it('says what is missing', async () => {
    const { root } = await open(userInfo({ signInMethod: null, sessionCount: 0 }));
    expect(facts(root)).toMatchObject({
      'Last sign-in': 'Never',
      'Sign-in method': 'Without password',
      'Two-factor sign-in': 'Off',
      'Signed-in devices': '0',
    });
    expect(row(root, 'Sign out everywhere')).toBeUndefined();
    expect(textOf(page(root))).toContain('Not signed in anywhere right now');
  });

  it('speaks German', async () => {
    const { root } = await open(userInfo({ signInMethod: null }), 'de');
    expect(facts(root)).toMatchObject({ Anmeldeart: 'Ohne Passwort', 'Letzte Anmeldung': 'Nie' });
    expect(row(root, 'Überall abmelden')).toBeDefined();
    expect(button(root, 'Benutzerkonto deaktivieren')).toBeDefined();
  });

  it('has an arrow only on the rows that open a sheet', async () => {
    const { root } = await open(userInfo({ mfaEnabled: true }));
    const arrow = (label: string) => row(root, label)!.querySelector('.pn-row-chev') !== null;
    expect(arrow('Create password link')).toBe(true);
    expect(arrow('Reset second factor')).toBe(true);
    expect(arrow('Sign out everywhere')).toBe(false);
  });

  it('lets every label wrap on a small phone instead of cutting it', async () => {
    const { root } = await open(userInfo({ mfaEnabled: true }), 'de');
    const titles = [...root.querySelectorAll('pn-list-row .pn-row-title')];
    expect(titles.length).toBeGreaterThan(6);
    for (const title of titles) {
      const label = title.querySelector('.ft-row-title-wrap');
      expect(textOf(label)).toBe(textOf(title));
      expect(getComputedStyle(label!).whiteSpace).toBe('normal');
    }
  });

  it('sends the administrator to the profile for the own account', async () => {
    const opened = await openAdmin(`/admin/users/${USER_ID}`);
    http()
      .expectOne(`${USERS_URL}/${USER_ID}`)
      .flush(userInfo({ id: USER_ID, name: 'Test User', isInstanceAdmin: true }));
    await opened.refresh();
    const text = textOf(page(opened.root));
    expect(text).toContain('This is you');
    expect(text).toContain('Administrator');
    expect(text).not.toContain('Access');
    expect(text).not.toContain('financial data');
    expect(page(opened.root).querySelectorAll('button')).toHaveLength(0);
  });

  it('is opened from the list, and leads back to it', async () => {
    const { root, refresh } = await openAdmin('/admin/users');
    http().expectOne(USERS_URL).flush([userInfo()]);
    await refresh();
    root.querySelector<HTMLElement>('.ft-user-row button')!.click();
    await refresh();
    http().expectOne(MIA_URL).flush(userInfo());
    await refresh();
    expect(TestBed.inject(Router).url).toBe(PAGE);
    root.querySelector<HTMLElement>('ft-page-header button[aria-label="Back"]')!.click();
    await refresh();
    http().expectOne(USERS_URL).flush([userInfo()]);
    expect(TestBed.inject(Router).url).toBe('/admin/users');
  });

  describe('sign out everywhere', () => {
    it('asks first, and does nothing on “Cancel”', async () => {
      const { root, refresh } = await open();
      row(root, 'Sign out everywhere')!.focus();
      row(root, 'Sign out everywhere')!.click();
      await refresh();
      expect(textOf(dialog())).toContain('Sign out everywhere?');
      expect(textOf(dialog())).toContain('Mia Kraus has to sign in again on all devices.');
      click(dialog()!, 'Cancel');
      await refresh();
      expect(document.activeElement).toBe(row(root, 'Sign out everywhere'));
    });

    it('signs out, and says so', async () => {
      const { root, press, succeed, toast } = await open();
      await press('Sign out everywhere', 'Sign out');
      await succeed('sign-out', userInfo({ sessionCount: 0 }));
      expect(toast).toHaveBeenCalledWith('Signed out on all devices', { tone: 'success' });
      expect(facts(root)['Signed-in devices']).toBe('0');
      // The row that was pressed leads nowhere any more.
      expect(document.activeElement).toBe(title(root));
    });
  });

  describe('deactivate and activate', () => {
    it('asks before it deactivates', async () => {
      const { root, refresh } = await open();
      button(root, 'Deactivate user account')!.focus();
      click(root, 'Deactivate user account');
      await refresh();
      expect(textOf(dialog())).toContain('Deactivate user account?');
      expect(textOf(dialog())).toContain(
        'Mia Kraus will be signed out everywhere and can’t sign in any more. The data is kept.',
      );
      click(dialog()!, 'Cancel');
      await refresh();
      expect(focused()).toBe('Deactivate user account');
    });

    it('deactivates, then activates at once; the focus stays on the button', async () => {
      const { root, press, succeed, toast } = await open();
      await press('Deactivate user account', 'Deactivate');
      await succeed('deactivate', DEACTIVATED);
      expect(toast).toHaveBeenLastCalledWith('User account deactivated', { tone: 'success' });
      expect(textOf(root.querySelector('.ft-member-head'))).toContain('Deactivated');
      expect(focused()).toBe('Activate user account');

      await press('Activate user account');
      await succeed('activate', userInfo({ sessionCount: 0 }));
      expect(toast).toHaveBeenLastCalledWith('User account activated', { tone: 'success' });
      expect(focused()).toBe('Deactivate user account');
    });

    it('leaves the focus where the user has put it meanwhile', async () => {
      const { root, press, succeed } = await open();
      await press('Sign out everywhere', 'Sign out');
      const back = root.querySelector<HTMLElement>('ft-page-header button[aria-label="Back"]')!;
      back.focus();
      await succeed('sign-out', userInfo());
      expect(document.activeElement).toBe(back);
    });

    it('sends one request, however often it is pressed', async () => {
      const { root, press, succeed } = await open(DEACTIVATED);
      await press('Activate user account');
      click(root, 'Activate user account');
      await settle();
      await succeed('activate', userInfo());
    });
  });

  describe('failures', () => {
    const URL = `${MIA_URL}/deactivate`;
    const deactivate = async () => {
      const opened = await open();
      await opened.press('Deactivate user account', 'Deactivate');
      return opened;
    };

    it('says that it did not work, and tries again when asked to', async () => {
      const { root, refresh, succeed, toast } = await deactivate();
      failWith(URL, 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      http().expectOne(MIA_URL).flush(userInfo());
      await refresh();
      expect(textOf(failure(root))).toContain('Not saved');
      expect(focused()).toBe('Deactivate user account');
      click(root, 'Retry');
      await sendChange();
      await succeed('deactivate', DEACTIVATED);
      expect(failure(root)).toBeNull();
      expect(toast).toHaveBeenCalledWith('User account deactivated', { tone: 'success' });
    });

    it('says how long to wait after too many attempts', async () => {
      const { root, refresh } = await deactivate();
      failWith(URL, 429, ErrorCode.RATE_LIMITED, { headers: { 'Retry-After': '120' } });
      await refresh();
      http().expectOne(MIA_URL).flush(userInfo());
      await refresh();
      expect(textOf(failure(root))).toContain('2 minutes');
    });

    it('says that the account is gone', async () => {
      const { root, refresh } = await deactivate();
      failWith(URL, 404, ErrorCode.NOT_FOUND);
      await refresh();
      expect(textOf(page(root))).toBe(
        'User account not found The user account has been deleted. Back',
      );
      expect(document.activeElement).toBe(title(root));
      click(page(root), 'Back');
      await refresh();
      http().expectOne(USERS_URL).flush([]);
      expect(TestBed.inject(Router).url).toBe('/admin/users');
    });

    it('closes the page when the role is gone', async () => {
      const { root, refresh, toast } = await deactivate();
      await refuseAdmin(URL, refresh);
      expect(textOf(page(root))).toContain('No access');
      expect(toast).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(title(root));
    });

    it('explains a refusal that is not about the role', async () => {
      const { root, refresh } = await deactivate();
      await refuseAdmin(URL, refresh, adminMe());
      http().expectOne(MIA_URL).flush(userInfo());
      await refresh();
      expect(textOf(failure(root))).toContain('Not saved');
    });

    it('takes a lost answer for a success if the account is deactivated', async () => {
      const { root, refresh, toast } = await deactivate();
      http().expectOne(URL).error(new ProgressEvent('error'));
      await refresh();
      http().expectOne(MIA_URL).flush(DEACTIVATED);
      await refresh();
      expect(toast).toHaveBeenCalledWith('User account deactivated', { tone: 'success' });
      expect(failure(root)).toBeNull();
    });

    it('says so if it is not, and never sends it again by itself', async () => {
      const { root, refresh, toast } = await deactivate();
      http().expectOne(URL).error(new ProgressEvent('error'));
      await refresh();
      http().expectOne(MIA_URL).flush(userInfo());
      await refresh();
      expect(textOf(failure(root))).toContain('Not saved');
      expect(toast).not.toHaveBeenCalled();
      // What is read later may say that it has worked after all.
      readAgainNow();
      await refresh();
      http().expectOne(MIA_URL).flush(DEACTIVATED);
      await refresh();
      expect(failure(root)).toBeNull();
    });

    it('waits for a decision after D02', async () => {
      const { root, refresh } = await deactivate();
      failWith(URL, 401, ErrorCode.UNAUTHENTICATED);
      await signInAgain();
      http().expectOne(MIA_URL).flush(userInfo());
      await refresh();
      expect(textOf(failure(root))).toContain(
        'You’re signed in again, but nothing has been changed yet.',
      );
    });
  });

  describe('states', () => {
    it('loads with a skeleton after a second', async () => {
      showLoadingStates();
      const { root, refresh } = await openAdmin(PAGE);
      await vi.waitFor(
        async () => {
          await refresh();
          expect(page(root).querySelector('[aria-busy="true"] pn-skeleton')).not.toBeNull();
        },
        { timeout: 2500 },
      );
      http().expectOne(MIA_URL).flush(userInfo());
    });

    it('says what went wrong, and tries again', async () => {
      const { root, refresh } = await openAdmin(PAGE);
      failWith(MIA_URL, 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      button(root, 'Retry')!.focus();
      click(root, 'Retry');
      await refresh();
      http().expectOne(MIA_URL).flush(userInfo());
      await refresh();
      expect(textOf(page(root))).toContain('Mia Kraus');
      expect(document.activeElement).toBe(title(root));
    });

    it('says that the account does not exist', async () => {
      const { root, refresh } = await openAdmin(PAGE);
      failWith(MIA_URL, 404, ErrorCode.NOT_FOUND);
      await refresh();
      expect(textOf(page(root))).toContain('User account not found');
    });

    it('is closed for everybody else, without a request', async () => {
      const { root } = await openAdmin(PAGE, me({}, 'en'));
      expect(textOf(page(root))).toContain('No access');
      http().expectNone(MIA_URL);
    });

    it('is not available offline', async () => {
      const { root, refresh } = await openAdmin(PAGE);
      await noAnswer(MIA_URL);
      await refresh();
      expect(textOf(page(root))).toContain('Administration is only available online.');
    });

    it('stays when the connection goes, with its actions disabled', async () => {
      const { root, refresh } = await open();
      TestBed.inject(Connectivity).lost();
      await refresh();
      expect(textOf(page(root))).toContain('Mia Kraus');
      expect(row(root, 'Sign out everywhere')!.disabled).toBe(true);
      const deactivate = button(root, 'Deactivate user account')!;
      expect(deactivate.disabled).toBe(true);
      const hint = document.getElementById(deactivate.getAttribute('aria-describedby')!);
      expect(textOf(hint)).toContain('once FinTrack answers');
    });
  });
});
