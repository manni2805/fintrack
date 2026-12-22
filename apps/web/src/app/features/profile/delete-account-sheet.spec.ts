import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ErrorCode, type HouseholdSummary, type MfaStatusResponse } from '@fintrack/shared';
import { OVERVIEW_URL, adminMe, adminOverview } from '../../../testing/admin';
import { privateSummary, sharedSummary } from '../../../testing/households';
import { loadPages } from '../../../testing/load-pages';
import { withoutLoadingStates } from '../../../testing/loading-states';
import { keptByBrowser, mfaStatus } from '../../../testing/mfa';
import {
  answerCsrf,
  button,
  click,
  failWith,
  field,
  fieldOf,
  http,
  me,
  openSignedIn,
  problem,
  provideTestApp,
  settle,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { ReloginService } from '../../core/auth/relogin.service';
import { SessionService } from '../../core/auth/session.service';
import { LanguageService } from '../../i18n/language.service';

const URL = '/api/auth/account/deletion';
const OFF = mfaStatus({ enabled: false, enabledAt: null, recoveryCodesLeft: 0 });
const PASSWORD = 'my password 123';

describe('B26 delete account', () => {
  loadPages(routes, 'profile', 'login', 'admin');
  withoutLoadingStates();

  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp({ routes }) }));
  afterEach(() => {
    http().verify();
    vi.restoreAllMocks();
    document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove());
  });

  const sheet = () => document.body.querySelector<HTMLElement>('.pn-sheet')!;
  const input = (name: string) =>
    document.body.querySelector<HTMLInputElement>(`.pn-sheet input[name="${name}"]`);

  /** `known` is what S15 has read, `fresh` what the sheet reads (`null`: no answer). */
  async function openSheet({
    known = OFF,
    fresh = known as MfaStatusResponse | null,
    households = [privateSummary()] as HouseholdSummary[] | null,
  } = {}) {
    const page = await openSignedIn('/profile', [], me({}, 'en'), known);
    click(page.root, 'Delete user account');
    await page.refresh();
    const answer = (url: string, body: object | null) => {
      const request = http().expectOne(url);
      if (body) request.flush(body);
      else
        request.flush(problem(500, ErrorCode.INTERNAL_ERROR), { status: 500, statusText: 'Error' });
    };
    answer('/api/me/mfa', fresh);
    answer('/api/households', households);
    await page.refresh();
    /** Fills in what is there and sends it; the first request asks for a token. */
    const send = async (code?: string, token = true) => {
      typeInto(sheet(), 'currentPassword', PASSWORD);
      if (code) typeInto(sheet(), 'code', code);
      click(sheet(), 'Delete user account');
      if (token) await answerCsrf();
      else await settle();
    };
    return { ...page, send };
  }

  it('S15 ends with the button and what it does', async () => {
    const { root } = await openSignedIn('/profile', []);
    const last = [...root.querySelectorAll<HTMLButtonElement>('.ft-page button')].at(-1)!;
    expect(textOf(last)).toBe('Delete user account');
    expect([...last.classList]).toEqual(
      expect.arrayContaining(['pn-btn-destructive', 'pn-btn-lg', 'pn-btn-block']),
    );
    const hint = document.getElementById(last.getAttribute('aria-describedby') ?? '');
    expect(textOf(hint)).toBe('Deletes your user account and your private household for good.');
  });

  it('says what happens before it asks for the password', async () => {
    await openSheet();
    expect(textOf(sheet().querySelector('.pn-sheet-title'))).toBe('Delete user account');
    expect(textOf(sheet())).toContain('This can’t be undone.');
    const items = [...sheet().querySelectorAll('li')].map(textOf);
    expect(items).toHaveLength(5);
    expect(items[0]).toBe('Your private household is deleted with everything in it.');
    expect(items[3]).toBe('Savings rates in shared households keep running.');
    expect(items[4]).toBe('A shared household with no other member is deleted.');
    expect(input('currentPassword')?.autocomplete).toBe('current-password');
    expect(document.activeElement).not.toBe(input('currentPassword'));
    expect(input('code')).toBeNull();
    const actions = [...sheet().querySelectorAll('.pn-sheet-actions button')];
    expect(actions.map(textOf)).toEqual(['Delete user account', 'Keep user account']);
    expect(actions[0]?.classList).toContain('pn-btn-destructive');
    expect(actions[1]?.classList).toContain('pn-btn-plain');
    for (const action of actions) expect(action.classList).toContain('pn-btn-lg');
  });

  it('names the shared households that go with their last member', async () => {
    const households = [
      privateSummary(),
      sharedSummary({ name: 'Holiday flat', memberCount: 1 }),
      sharedSummary({ name: 'Family', memberCount: 3 }),
      sharedSummary({ name: 'Boat', memberCount: 1 }),
    ];
    await openSheet({ households });
    expect(textOf([...sheet().querySelectorAll('li')].at(-1))).toBe(
      'A shared household with no other member is deleted. At the moment: “Holiday flat” and “Boat”.',
    );
  });

  it('puts a name in quotation marks of the language, as it can read like a sentence', async () => {
    const households = [
      privateSummary(),
      sharedSummary({ name: 'Nur ich allein', memberCount: 1 }),
    ];
    const { refresh } = await openSheet({ households });
    TestBed.inject(LanguageService).use('de');
    await refresh();
    expect(textOf([...sheet().querySelectorAll('li')].at(-1))).toContain(
      'Zurzeit: „Nur ich allein“.',
    );
  });

  it('works without the answers it has asked for', async () => {
    await openSheet({ known: mfaStatus(), fresh: null, households: null });
    expect(sheet().querySelectorAll('li')).toHaveLength(5);
    expect(input('code')).not.toBeNull();
    expect(sheet().querySelector('.pn-banner-danger')).toBeNull();
  });

  it('sends the password, and ends on the sign-in page', async () => {
    const { send, harness } = await openSheet();
    await send();
    const request = http().expectOne({ method: 'POST', url: URL });
    expect(request.request.body).toEqual({ currentPassword: PASSWORD });
    request.flush(null, { status: 204, statusText: 'No Content' });
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/login'));
    harness.detectChanges();
    expect(textOf(harness.routeNativeElement)).toContain('Your user account is deleted.');
    // PnSheet removes the sheet after its closing animation (380 ms).
    await vi.waitFor(() => expect(input('currentPassword')).toBeNull());
    expect(await keptByBrowser()).not.toContain(PASSWORD);
  });

  it('with a second factor: the focus goes to the field that was wrong', async () => {
    const { send, refresh } = await openSheet({ known: mfaStatus() });
    expect(textOf(sheet())).toContain('Enter your current password and a code');
    await send('123456');
    const wrongPassword = { currentPassword: field('CURRENT_PASSWORD_INCORRECT') };
    failWith(URL, 400, ErrorCode.VALIDATION_FAILED, { errors: wrongPassword });
    await refresh();
    expect(textOf(fieldOf(sheet(), 'currentPassword'))).toContain('password is incorrect.');
    expect(document.activeElement).toBe(input('currentPassword'));

    await send('654321', false);
    const request = http().expectOne(URL);
    expect(request.request.body).toEqual({ currentPassword: PASSWORD, code: '654321' });
    const body = { status: 400, code: ErrorCode.VALIDATION_FAILED, title: '', type: '' };
    const errors = { code: field('MFA_CODE_INVALID') };
    request.flush({ ...body, params: {}, errors }, { status: 400, statusText: 'Bad Request' });
    await refresh();
    expect(document.activeElement).toBe(input('code'));
  });

  it('asks for a code once the API does: the factor was set up in another tab', async () => {
    const { send, refresh } = await openSheet({ fresh: null });
    expect(input('code')).toBeNull();
    await send();
    failWith(URL, 400, ErrorCode.VALIDATION_FAILED, { errors: { code: field('IS_STRING') } });
    await refresh();
    expect(document.activeElement).toBe(input('code'));
    expect(textOf(sheet())).toContain('Enter the code.');
  });

  it('asks for a code that S15 did not know of yet', async () => {
    await openSheet({ known: OFF, fresh: mfaStatus() });
    expect(input('code')).not.toBeNull();
  });

  describe('for the administrator', () => {
    const notice = () => sheet().querySelector<HTMLElement>('.pn-banner-info');
    const openAsAdmin = async (language: 'de' | 'en') => {
      const page = await openSignedIn('/profile', [], adminMe(language));
      click(page.root, language === 'de' ? 'Benutzerkonto löschen' : 'Delete user account');
      await page.refresh();
      return page;
    };

    it('says that the role has to go first, and asks nothing', async () => {
      const { refresh } = await openAsAdmin('en');
      expect(textOf(notice())).toBe(
        'You are the administratorTransfer the role to another person first. Then you can delete your user account.',
      );
      expect(input('currentPassword')).toBeNull();
      expect(button(sheet(), 'Delete user account')).toBeUndefined();
      const open = button(sheet(), 'Open administration')!;
      for (const name of ['pn-btn-filled', 'pn-btn-lg', 'pn-btn-block']) {
        expect(open.classList).toContain(name);
      }
      await vi.waitFor(() => expect(document.activeElement).toBe(open));
      expect(document.getElementById(open.getAttribute('aria-describedby')!)).toBe(
        sheet().querySelector('pn-banner'),
      );
      open.click();
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/admin');
      http().expectOne('/api/me/mfa').flush(mfaStatus());
      http().expectOne(OVERVIEW_URL).flush(adminOverview());
      await vi.waitFor(() => expect(sheet()).toBeNull());
      await refresh();
      await vi.waitFor(() => expect(textOf(document.activeElement)).toBe('Administration'));
    });

    it('speaks German', async () => {
      await openAsAdmin('de');
      expect(textOf(notice())).toBe(
        'Du bist AdministratorÜbertrage die Rolle zuerst an eine andere Person. Danach kannst du dein Benutzerkonto löschen.',
      );
      expect(button(sheet(), 'Administration öffnen')).toBeDefined();
    });

    it('says the same if the role came while the app did not know (409)', async () => {
      const { send, refresh } = await openSheet();
      await send();
      failWith(URL, 409, ErrorCode.LAST_INSTANCE_ADMIN);
      await refresh();
      expect(textOf(notice())).toContain('Transfer the role to another person first.');
      expect(input('currentPassword')).toBeNull();
      await vi.waitFor(() =>
        expect(document.activeElement).toBe(button(sheet(), 'Open administration')),
      );
      click(sheet(), 'Open administration');
      await refresh();
      // S30 is only open to somebody the app knows as the administrator.
      http().expectOne('/api/auth/me').flush(adminMe());
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/admin');
      http().expectOne('/api/me/mfa').flush(mfaStatus());
      http().expectOne(OVERVIEW_URL).flush(adminOverview());
    });
  });

  it('after a lost answer says that the account may be gone', async () => {
    const { send, refresh } = await openSheet();
    await send();
    http().expectOne(URL).error(new ProgressEvent('error'));
    await settle();
    http().expectOne('/api/auth/me').error(new ProgressEvent('error'));
    await refresh();
    expect(textOf(sheet().querySelector('.pn-banner-danger'))).toContain(
      'Your user account may already be deleted.',
    );
    expect(input('currentPassword')?.value).toBe(PASSWORD);
  });

  it('after signing in again (E5) the sheet is still there and the user decides again', async () => {
    const { send, refresh } = await openSheet({ known: mfaStatus() });
    await send('123456');
    failWith(URL, 401, ErrorCode.UNAUTHENTICATED);
    await settle();
    const signedIn = TestBed.inject(ReloginService).signIn(PASSWORD);
    await settle();
    http().expectOne('/api/auth/login').flush({ status: 'signedIn' });
    await answerCsrf('new');
    http().expectOne('/api/auth/me').flush(me({}, 'en'));
    await signedIn;
    await refresh();
    http().expectNone(URL);
    expect(textOf(sheet().querySelector('.pn-banner-danger'))).toBe(
      'You’re signed in again, but your user account isn’t deleted yet.',
    );
    expect(input('currentPassword')?.value).toBe(PASSWORD);
    expect(input('code')?.value).toBe('');

    await send('654321', false);
    const request = http().expectOne(URL);
    expect(request.request.body).toEqual({ currentPassword: PASSWORD, code: '654321' });
    request.flush(null, { status: 204, statusText: 'No Content' });
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/login'));
  });

  it('offline: can be read, but not sent', async () => {
    const { refresh } = await openSheet();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    await refresh();
    const submit = button(sheet(), 'Delete user account')!;
    expect(submit.disabled).toBe(true);
    const reason = document.getElementById(submit.getAttribute('aria-describedby') ?? '');
    expect(textOf(reason)).toContain('You are offline.');
    expect(button(sheet(), 'Keep user account')?.disabled).toBe(false);
  });

  it.each([
    ['"Keep user account"', () => click(sheet(), 'Keep user account')],
    ['the end of the session (E5)', () => TestBed.inject(SessionService).endLocally()],
  ])('closes and drops the password with %s', async (_, close) => {
    await openSheet();
    typeInto(sheet(), 'currentPassword', PASSWORD);
    close();
    await vi.waitFor(() => expect(input('currentPassword')).toBeNull());
  });
});
