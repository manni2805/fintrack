import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { type AdminUserInfo, type ConfigResponse, ErrorCode } from '@fintrack/shared';
import { PnToast } from '@manni2805/pane/toast';
import {
  MIA_ID,
  MIA_URL,
  USERS_URL,
  adminMe,
  openAdmin,
  refuseAdmin,
  sendChange,
  signInAgain,
  userInfo,
} from '../../../testing/admin';
import { loadPages } from '../../../testing/load-pages';
import { withoutLoadingStates } from '../../../testing/loading-states';
import { expectLabelsToWrap, keptByBrowser, mfaStatus } from '../../../testing/mfa';
import {
  LEVEL_1,
  button,
  click,
  failWith,
  field,
  fieldOf,
  focused,
  http,
  provideTestApp,
  settle,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { LanguageService } from '../../i18n/language.service';
import { SessionService } from '../../core/auth/session.service';
import { provideFinTrackIcons } from '../../core/icons/fintrack-icons';
import { Connectivity } from '../../core/network/connectivity';

const PAGE = `/admin/users/${MIA_ID}`;
const LINK_URL = `${MIA_URL}/password-reset-link`;
const DELETE_URL = `${MIA_URL}/deletion`;
const RESET_URL = `${MIA_URL}/mfa-reset`;
const LINK = 'https://fintrack.example/reset-password#token=abcdefghijklmnopqrstuvwxyz0123456789';
const PASSWORD = 'my password 123';
const MFA_OFF = mfaStatus({ enabled: false, enabledAt: null, recoveryCodesLeft: 0 });
const WITH_MFA = userInfo({ mfaEnabled: true });
const NO_CONTENT = { status: 204, statusText: 'No Content' };

describe('B34 account action', () => {
  loadPages(routes, 'admin/users', 'admin/users/:userId');
  withoutLoadingStates();
  let writeText: ReturnType<typeof vi.fn<(text: string) => Promise<void>>>;
  beforeEach(() => {
    writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    TestBed.configureTestingModule({
      providers: [provideTestApp({ routes }), provideFinTrackIcons()],
    });
  });
  afterEach(() => {
    http().verify();
    vi.restoreAllMocks();
    Reflect.deleteProperty(navigator, 'clipboard');
    document.body.querySelectorAll('pn-dialog-host, .pn-sheet').forEach((e) => e.remove());
  });

  const sheet = () => document.body.querySelector<HTMLElement>('.pn-sheet')!;
  const sheetTitle = () => textOf(sheet().querySelector('.pn-sheet-title'));
  const isClosed = () => vi.waitFor(() => expect(sheet()).toBeNull(), { timeout: 2000 });

  async function open(
    action: string,
    {
      user = WITH_MFA,
      mfa = MFA_OFF,
      language = 'en' as 'de' | 'en',
    }: { user?: AdminUserInfo; mfa?: typeof MFA_OFF; language?: 'de' | 'en' } = {},
  ) {
    const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
    const page = await openAdmin(PAGE, adminMe(language));
    const { root, refresh } = page;
    http().expectOne(MIA_URL).flush(user);
    await refresh();
    const row = () =>
      [...root.querySelectorAll<HTMLButtonElement>('button.pn-row')].find(
        (each) => textOf(each.querySelector('.pn-row-title')) === action,
      );
    const openSheet = async (now = mfa) => {
      const pressed = row() ?? button(root, action)!;
      pressed.focus();
      pressed.click();
      await refresh();
      http().expectOne('/api/me/mfa').flush(now);
      await refresh();
    };
    await openSheet();
    const send = async (submit: string, code?: string) => {
      typeInto(sheet(), 'currentPassword', PASSWORD);
      if (code) typeInto(sheet(), 'code', code);
      await refresh();
      click(sheet(), submit);
      await sendChange();
    };
    const readUser = async (after: AdminUserInfo) => {
      http().expectOne(MIA_URL).flush(after);
      await refresh();
    };
    const title = () => root.querySelector(`ft-page-header :is(${LEVEL_1})`);
    return { ...page, toast, row, openSheet, send, readUser, title };
  }

  describe('password link', () => {
    const openLink = (options: Parameters<typeof open>[1] = {}) =>
      open('Create password link', { user: userInfo(), ...options });

    async function created() {
      const page = await openLink();
      await page.send('Create link');
      http().expectOne(LINK_URL).flush({ link: LINK, expiresAt: '2026-12-22T12:00:00.000Z' });
      await page.refresh();
      await page.readUser(userInfo());
      return page;
    }

    it('says what it is for, and asks for the password', async () => {
      const { send } = await openLink();
      expect(sheetTitle()).toBe('Create password link');
      expect(textOf(sheet())).toContain(
        'You get a link that lets Mia Kraus set a new password. First confirm that it’s you.',
      );
      await vi.waitFor(() => expect(focused()).toBe('currentPassword'));
      expect(sheet().querySelector('input[name="code"]')).toBeNull();
      expectLabelsToWrap(sheet().querySelector('.pn-sheet-actions')!);
      await send('Create link');
      const request = http().expectOne({ method: 'POST', url: LINK_URL });
      expect(request.request.body).toEqual({ currentPassword: PASSWORD });
      request.flush({ link: LINK, expiresAt: '2026-12-22T12:00:00.000Z' });
      await settle();
      http().expectOne(MIA_URL).flush(userInfo());
    });

    it('is missing without a password, and while the account is deactivated', async () => {
      const { root, refresh } = await openAdmin(PAGE);
      http()
        .expectOne(MIA_URL)
        .flush(userInfo({ signInMethod: null }));
      await refresh();
      expect(textOf(root)).not.toContain('Create password link');
      root.querySelector<HTMLElement>('ft-page-header button[aria-label="Back"]')!.click();
      await refresh();
      http().expectOne('/api/admin/users').flush([userInfo()]);
      await refresh();
      root.querySelector<HTMLElement>('.ft-user-row button')!.click();
      await refresh();
      http()
        .expectOne(MIA_URL)
        .flush(userInfo({ deactivated: true }));
      await refresh();
      expect(textOf(root)).not.toContain('Create password link');
    });

    it('shows the link once, to be copied', async () => {
      const { refresh, toast, row } = await created();
      expect(sheetTitle()).toBe('Password link');
      const link = sheet().querySelector('.ft-mfa-key')!;
      expect(textOf(link)).toBe(LINK);
      expect(getComputedStyle(link).textAlign).toBe('start');
      expect(textOf(sheet())).toContain('Give the link only to Mia Kraus');
      expect(textOf(sheet())).toContain('Valid for 24 hours and only once.');
      await vi.waitFor(() => expect(focused()).toBe('Copy link'));
      click(sheet(), 'Copy link');
      await settle();
      expect(writeText).toHaveBeenCalledWith(LINK);
      expect(toast).toHaveBeenCalledWith('Link copied', { tone: 'success' });
      click(sheet(), 'Done');
      await refresh();
      await isClosed();
      expect(document.activeElement).toBe(row());
    });

    it('forgets the link with the sheet', async () => {
      const logged = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
        vi.spyOn(console, level),
      );
      const { refresh, openSheet } = await created();
      expect(await keptByBrowser()).not.toContain('abcdefghijklmnop');
      click(sheet(), 'Done');
      await refresh();
      await isClosed();
      expect(document.documentElement.outerHTML).not.toContain('abcdefghijklmnop');
      expect(logged.flatMap((spy) => spy.mock.calls).join()).not.toContain('abcdefghijklmnop');
      await openSheet();
      expect(sheetTitle()).toBe('Create password link');
      expect(sheet().querySelector<HTMLInputElement>('input[name="currentPassword"]')?.value).toBe(
        '',
      );
    });

    it('closes with the session', async () => {
      await created();
      TestBed.inject(SessionService).endLocally();
      await isClosed();
      expect(document.documentElement.outerHTML).not.toContain('abcdefghijklmnop');
      http().match(() => true);
    });

    it('does not show a link that comes after the sheet was closed', async () => {
      const { refresh, send, openSheet, readUser } = await openLink();
      await send('Create link');
      sheet().querySelector<HTMLElement>('button[aria-label="Close"]')!.click();
      await refresh();
      await isClosed();
      await openSheet();
      http().expectOne(LINK_URL).flush({ link: LINK, expiresAt: '2026-12-22T12:00:00.000Z' });
      await refresh();
      await readUser(userInfo());
      expect(sheetTitle()).toBe('Create password link');
      expect(document.documentElement.outerHTML).not.toContain('abcdefghijklmnop');
    });

    it('says after a lost answer that a new link is needed', async () => {
      const { refresh, send } = await openLink({ mfa: mfaStatus() });
      await send('Create link', '123456');
      http().expectOne(LINK_URL).error(new ProgressEvent('error'));
      await refresh();
      expect(textOf(sheet())).toContain('There may already be a link');
      expect(sheet().querySelector<HTMLInputElement>('input[name="code"]')?.value).toBe('');
      http().expectNone(LINK_URL);
    });

    it.each([
      [ErrorCode.USER_DEACTIVATED, userInfo({ deactivated: true })],
      [ErrorCode.USER_HAS_NO_PASSWORD, userInfo({ signInMethod: null })],
    ])('closes on %s, and shows what is true', async (code, after) => {
      const { refresh, send, readUser, toast, row, title } = await openLink();
      await send('Create link');
      failWith(LINK_URL, 409, code);
      await refresh();
      await readUser(after);
      await isClosed();
      expect(toast).toHaveBeenCalledWith(expect.any(String), { tone: 'danger' });
      expect(toast.mock.calls[0]?.[0]).not.toContain('errors.');
      expect(row()).toBeUndefined();
      await vi.waitFor(() => expect(document.activeElement).toBe(title()));
    });
  });

  describe('deletion', () => {
    const DELETE = 'Delete user account and data';
    const openDelete = () => open(DELETE, { user: userInfo({ deactivated: true }) });
    /** S31 stands there without the person. */
    const expectDeleted = async ({
      root,
      refresh,
      toast,
      title,
    }: Awaited<ReturnType<typeof open>>) => {
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/admin/users');
      http()
        .expectOne(USERS_URL)
        .flush([userInfo({ id: 'other', name: 'Zoe' })]);
      await refresh();
      expect(textOf(root)).not.toContain('Mia Kraus');
      expect(toast).toHaveBeenCalledWith('User account deleted', { tone: 'success' });
      await isClosed();
      await vi.waitFor(() => expect(document.activeElement).toBe(title()));
    };

    it('says what goes and what stays, also in German', async () => {
      const { root } = await openDelete();
      expect(textOf(sheet())).toContain(
        'The private household of Mia Kraus is deleted with all its data. Shared households stay for the others. This can’t be undone.',
      );
      expect(button(sheet(), 'Delete permanently')?.classList).toContain('pn-btn-destructive');
      TestBed.inject(LanguageService).use('de');
      await settle();
      expect(button(root, 'Benutzerkonto und Daten löschen')).toBeDefined();
      expect(textOf(sheet())).toContain('Das lässt sich nicht rückgängig machen.');
    });

    it('changes nothing when the sheet is closed', async () => {
      const { refresh } = await openDelete();
      sheet().querySelector<HTMLElement>('button[aria-label="Close"]')!.click();
      await refresh();
      await isClosed();
      expect(focused()).toBe(DELETE);
      http().expectNone(DELETE_URL);
    });

    it('deletes, and opens the list', async () => {
      const page = await openDelete();
      await page.send('Delete permanently');
      const request = http().expectOne({ method: 'POST', url: DELETE_URL });
      expect(request.request.body).toEqual({ currentPassword: PASSWORD });
      request.flush(null, NO_CONTENT);
      await expectDeleted(page);
    });

    it('has worked after a lost answer if the account is gone', async () => {
      const page = await openDelete();
      await page.send('Delete permanently');
      http().expectOne(DELETE_URL).error(new ProgressEvent('error'));
      await page.refresh();
      failWith(MIA_URL, 404, ErrorCode.NOT_FOUND);
      await expectDeleted(page);
    });

    it('has not worked if the account is still there, and is never sent again by itself', async () => {
      const page = await openDelete();
      await page.send('Delete permanently');
      http().expectOne(DELETE_URL).error(new ProgressEvent('error'));
      await page.refresh();
      await page.readUser(userInfo());
      expect(textOf(sheet())).toContain('The user account isn’t deleted yet. Try again.');
      http().expectNone(DELETE_URL);
    });

    it('says that it does not know without an answer', async () => {
      const page = await openDelete();
      await page.send('Delete permanently');
      http().expectOne(DELETE_URL).error(new ProgressEvent('error'));
      await page.refresh();
      http().expectOne(MIA_URL).error(new ProgressEvent('error'));
      await page.refresh();
      expect(textOf(sheet())).toContain('The user account may already be deleted.');
    });

    it('says that somebody else has deleted it', async () => {
      const { root, refresh, send, toast } = await openDelete();
      await send('Delete permanently');
      failWith(DELETE_URL, 404, ErrorCode.NOT_FOUND);
      await refresh();
      await isClosed();
      expect(textOf(root)).toContain('The user account has been deleted.');
      expect(toast).not.toHaveBeenCalled();
    });

    it('waits for a decision after D02', async () => {
      const { refresh, send } = await openDelete();
      await send('Delete permanently');
      failWith(DELETE_URL, 401, ErrorCode.UNAUTHENTICATED);
      await signInAgain();
      await refresh();
      expect(textOf(sheet())).toContain('nothing has been changed yet');
      http().expectNone(DELETE_URL);
    });
  });

  describe('second factor', () => {
    const RESET = 'Reset second factor';

    it('is there only while the person has one', async () => {
      const { root, refresh } = await openAdmin(PAGE);
      http().expectOne(MIA_URL).flush(userInfo());
      await refresh();
      expect(textOf(root)).not.toContain(RESET);
    });

    it('says what happens', async () => {
      await open(RESET);
      expect(textOf(sheet())).toContain(
        'First make sure the request really comes from Mia Kraus. After that the password is enough to sign in, and all devices are signed out.',
      );
      expect(button(sheet(), 'Reset')?.classList).toContain('pn-btn-destructive');
    });

    it('speaks German', async () => {
      await open('Zweiten Faktor zurücksetzen', { language: 'de' });
      expect(sheetTitle()).toBe('Zweiten Faktor zurücksetzen');
      expect(textOf(sheet())).toContain(
        'Prüfe zuerst, dass die Bitte wirklich von Mia Kraus kommt.',
      );
      expect(button(sheet(), 'Zurücksetzen')).toBeDefined();
    });

    it('says that the person sets it up again where the instance requires it', async () => {
      const config = { localMfa: 'required' } as ConfigResponse;
      Object.defineProperty(TestBed.inject(SessionService), 'config', { value: signal(config) });
      await open(RESET);
      expect(textOf(sheet())).toContain('The person sets it up again at the next sign-in.');
      expect(textOf(sheet())).not.toContain('the password is enough');
    });

    it('resets it with password and code', async () => {
      const { refresh, send, readUser, toast, row, title } = await open(RESET, {
        mfa: mfaStatus(),
      });
      await send('Reset', '123456');
      const request = http().expectOne({ method: 'POST', url: RESET_URL });
      expect(request.request.body).toEqual({ currentPassword: PASSWORD, code: '123456' });
      request.flush(null, NO_CONTENT);
      await refresh();
      await readUser(userInfo({ sessionCount: 0 }));
      await isClosed();
      expect(toast).toHaveBeenCalledWith('Second factor reset', { tone: 'success' });
      expect(row()).toBeUndefined();
      await vi.waitFor(() => expect(document.activeElement).toBe(title()));
    });

    it('changes nothing when the sheet is closed', async () => {
      const { refresh, row } = await open(RESET);
      sheet().querySelector<HTMLElement>('button[aria-label="Close"]')!.click();
      await refresh();
      await isClosed();
      expect(document.activeElement).toBe(row());
      http().expectNone(RESET_URL);
    });

    it('sends nothing without a password', async () => {
      const { refresh } = await open(RESET);
      click(sheet(), 'Reset');
      await refresh();
      expect(textOf(fieldOf(sheet(), 'currentPassword'))).toContain('Fill in this field.');
      expect(focused()).toBe('currentPassword');
      http().expectNone(RESET_URL);
    });

    it('says at the field that the password is wrong', async () => {
      const { refresh, send } = await open(RESET);
      await send('Reset');
      failWith(RESET_URL, 400, ErrorCode.VALIDATION_FAILED, {
        errors: { currentPassword: field('CURRENT_PASSWORD_INCORRECT') },
      });
      await refresh();
      expect(
        fieldOf(sheet(), 'currentPassword').querySelector('[aria-invalid="true"]'),
      ).not.toBeNull();
      expect(focused()).toBe('currentPassword');
    });

    it('asks for the code when the API wants one', async () => {
      const { refresh, send } = await open(RESET);
      await send('Reset');
      failWith(RESET_URL, 400, ErrorCode.VALIDATION_FAILED, {
        errors: { code: field('IS_STRING') },
      });
      await refresh();
      expect(sheet().querySelector('input[name="code"]')).not.toBeNull();
      expect(textOf(sheet())).toContain('Enter the code.');
    });

    it('says how long to wait after too many attempts', async () => {
      const { refresh, send } = await open(RESET);
      await send('Reset');
      failWith(RESET_URL, 429, ErrorCode.RATE_LIMITED, { headers: { 'Retry-After': '120' } });
      await refresh();
      expect(textOf(sheet())).toContain('2 minutes');
    });

    it('closes when the person has none any more', async () => {
      const { refresh, send, readUser, toast } = await open(RESET);
      await send('Reset');
      failWith(RESET_URL, 409, ErrorCode.MFA_NOT_ENABLED);
      await refresh();
      await readUser(userInfo());
      await isClosed();
      expect(toast).toHaveBeenCalledWith(expect.any(String), { tone: 'danger' });
    });

    it('says that the account is gone', async () => {
      const { root, refresh, send } = await open(RESET);
      await send('Reset');
      failWith(RESET_URL, 404, ErrorCode.NOT_FOUND);
      await refresh();
      await isClosed();
      expect(textOf(root)).toContain('The user account has been deleted.');
    });

    it('goes with the page when the role is lost', async () => {
      const { root, refresh, send, toast, title } = await open(RESET);
      await send('Reset');
      await refuseAdmin(RESET_URL, refresh);
      await isClosed();
      expect(textOf(root)).toContain('No access');
      expect(toast).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(document.activeElement).toBe(title()));
    });

    it('waits for a decision after D02', async () => {
      const { refresh, send } = await open(RESET, { mfa: mfaStatus() });
      await send('Reset', '123456');
      failWith(RESET_URL, 401, ErrorCode.UNAUTHENTICATED);
      await signInAgain();
      await refresh();
      expect(textOf(sheet())).toContain(
        'You’re signed in again, but nothing has been changed yet.',
      );
      expect(sheet().querySelector<HTMLInputElement>('input[name="code"]')?.value).toBe('');
      http().expectNone(RESET_URL);
    });

    describe('after a lost answer', () => {
      const lose = async () => {
        const page = await open(RESET);
        await page.send('Reset');
        http().expectOne(RESET_URL).error(new ProgressEvent('error'));
        await page.refresh();
        return page;
      };

      it('has worked if the factor is gone', async () => {
        const { readUser, toast } = await lose();
        await readUser(userInfo());
        await readUser(userInfo());
        await isClosed();
        expect(toast).toHaveBeenCalledWith('Second factor reset', { tone: 'success' });
      });

      it('has not worked if it is still there', async () => {
        const { readUser } = await lose();
        await readUser(WITH_MFA);
        expect(textOf(sheet())).toContain('The second factor isn’t reset yet. Try again.');
        http().expectNone(RESET_URL);
      });

      it('says that it does not know without an answer', async () => {
        const { refresh } = await lose();
        http().expectOne(MIA_URL).error(new ProgressEvent('error'));
        await refresh();
        expect(textOf(sheet())).toContain('The second factor may already be reset.');
      });
    });

    it('is disabled offline, with the usual line', async () => {
      const { refresh, row } = await open(RESET);
      TestBed.inject(Connectivity).lost();
      await refresh();
      const submit = button(sheet(), 'Reset')!;
      expect(submit.disabled).toBe(true);
      expect(textOf(document.getElementById(submit.getAttribute('aria-describedby')!))).toContain(
        'You can make changes again once you are online.',
      );
      expect(row()!.disabled).toBe(true);
    });
  });
});
