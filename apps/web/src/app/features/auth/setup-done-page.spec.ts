import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ErrorCode } from '@fintrack/shared';
import { PnToast } from '@manni2805/pane/toast';
import {
  REGISTRATION_URL,
  adminMe,
  registration,
  sendChange,
  signInAgain,
} from '../../../testing/admin';
import { loadPages } from '../../../testing/load-pages';
import { withoutLoadingStates } from '../../../testing/loading-states';
import { ENROLMENT, RECOVERY_CODES } from '../../../testing/mfa';
import { noAnswer } from '../../../testing/offline';
import {
  LEVEL_1,
  answerCsrf,
  button,
  click,
  failWith,
  http,
  me,
  openPage,
  openSignedIn,
  problem,
  provideTestApp,
  respond,
  settle,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { provideRouteFocus } from '../../building-blocks/page-focus/route-focus';
import { SessionService } from '../../core/auth/session.service';
import { provideFinTrackIcons } from '../../core/icons/fintrack-icons';
import { Connectivity } from '../../core/network/connectivity';

const PATCH = { method: 'PATCH', url: REGISTRATION_URL };
const GET = { method: 'GET', url: REGISTRATION_URL };

describe('A08 you are the administrator', () => {
  loadPages(routes, 'setup', 'setup/done', 'login', 'login/two-factor', 'welcome', '');
  withoutLoadingStates();
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [provideTestApp({ routes }), provideFinTrackIcons(), provideRouteFocus()],
    }),
  );
  afterEach(() => http().verify());

  const url = () => TestBed.inject(Router).url;
  const toast = () => TestBed.inject(PnToast).current();

  /** Creates the first account on A00. */
  async function setUp(status: 'signedIn' | 'mfaEnrolmentRequired') {
    const { harness, refresh } = await openPage('/setup', { setupRequired: true });
    const root = () => harness.routeNativeElement as HTMLElement;
    typeInto(root(), 'name', 'Admin');
    typeInto(root(), 'email', 'admin@example.com');
    typeInto(root(), 'password', 'a long enough password');
    click(root(), 'Create administrator account');
    await respond(refresh, '/api/setup', (path) => http().expectOne(path).flush({ status }));
    await answerCsrf('admin');
    return { harness, refresh, root };
  }

  async function open(language: 'de' | 'en' = 'en') {
    const page = await setUp('signedIn');
    http().expectOne('/api/auth/me').flush(adminMe(language));
    await page.refresh();
    await page.refresh();
    const radio = (mode: string) =>
      page.root().querySelector<HTMLInputElement>(`input[value="${mode}"]`)!;
    const chosen = () => page.root().querySelector<HTMLInputElement>('input:checked')?.value;
    /** Chooses with the focus on it, as a mouse and the arrow keys do. */
    const choose = async (mode: string) => {
      radio(mode).focus();
      radio(mode).click();
      await sendChange();
    };
    return { ...page, radio, chosen, choose };
  }

  const banner = (root: HTMLElement) => textOf(root.querySelector('.pn-banner-danger'));

  /** The mode is saved, and the app reads its configuration again. */
  async function saved(mode: 'open' | 'invite' | 'closed', refresh: () => Promise<void>) {
    http()
      .expectOne(PATCH)
      .flush(registration({ registrationMode: mode }));
    await settle();
    http().expectOne('/api/config').flush({
      setupRequired: false,
      registrationMode: mode,
      mailEnabled: false,
      localMfa: 'optional',
    });
    await refresh();
  }

  it('says once after the setup what the role means', async () => {
    const { root, chosen } = await open();
    expect(url()).toBe('/setup/done');
    expect(root().querySelectorAll(LEVEL_1)).toHaveLength(1);
    expect(textOf(root().querySelector('h1'))).toBe('You are the administrator');
    expect(document.activeElement).toBe(root().querySelector('h1'));
    expect(textOf(root())).toContain('You created the first user account of this FinTrack.');
    expect(
      [...root().querySelector('pn-list')!.querySelectorAll('pn-list-row')].map((row) => [
        textOf(row.querySelector('.pn-row-title')),
        textOf(row.querySelector('.pn-row-sub')),
      ]),
    ).toEqual([
      ['Users and invitations', 'You decide who can create a user account.'],
      ['Status of the instance', 'You see whether mail, network and database work.'],
      [
        'No financial data of others',
        'Accounts and savings goals of other people stay invisible to you.',
      ],
    ]);
    expect(root().querySelector('[role="radiogroup"]')?.getAttribute('aria-label')).toBe(
      'Who can create a user account?',
    );
    expect([...root().querySelectorAll('ft-choice-list label')].map(textOf)).toEqual([
      'Open',
      'Invite only',
      'Closed',
    ]);
    expect(chosen()).toBe('invite');
    expect(textOf(root())).toContain('You can change this later under “Administration”.');
    // No way back, and not the frame of the app.
    expect(root().querySelector('button[aria-label="Back"]')).toBeNull();
  });

  it('speaks German', async () => {
    const { root } = await open('de');
    expect(textOf(root().querySelector('h1'))).toBe('Du bist Administrator');
    expect(textOf(root())).toContain('Du hast das erste Benutzerkonto dieses FinTrack erstellt.');
    expect(textOf(root())).toContain('Wer darf ein Benutzerkonto erstellen?');
    expect(textOf(root())).toContain('Du kannst das später unter „Administration“ ändern.');
    expect(button(root(), 'Weiter')).toBeDefined();
  });

  it('continues to the start page, and does not come back', async () => {
    const { harness, root, refresh } = await open();
    click(root(), 'Continue');
    await refresh();
    expect(url()).toBe('/');
    await harness.navigateByUrl('/setup/done');
    expect(url()).toBe('/');
  });

  it.each([
    ['the administrator', adminMe(), '/setup/done'],
    ['somebody else', me({}, 'en'), '/'],
  ])('after a setup whose session could not be read, %s signs in', async (_, user, target) => {
    const { root, refresh } = await setUp('signedIn');
    failWith('/api/auth/me', 500, ErrorCode.INTERNAL_ERROR);
    await refresh();
    expect(url()).toBe('/setup');
    // The next try says that the setup is done, and leads to A03.
    click(root(), 'Create administrator account');
    await settle();
    failWith('/api/setup', 409, ErrorCode.SETUP_ALREADY_COMPLETED);
    await refresh();
    click(root(), 'Sign in');
    await refresh();
    expect(url()).toBe('/login');
    typeInto(root(), 'email', 'admin@example.com');
    typeInto(root(), 'password', 'a long enough password');
    click(root(), 'Sign in');
    await settle();
    http().expectOne('/api/auth/login').flush({ status: 'signedIn' });
    await answerCsrf('signed-in');
    http().expectOne('/api/auth/me').flush(user);
    await refresh();
    await refresh();
    expect(url()).toBe(target);
  });

  it('comes after the set-up of a required second factor (A07)', async () => {
    const { root, refresh } = await setUp('mfaEnrolmentRequired');
    expect(url()).toBe('/login/two-factor');
    http().expectOne('/api/auth/mfa/enrolment').flush(ENROLMENT);
    await refresh();
    await refresh();
    typeInto(root(), 'code', '123456');
    click(root(), 'Turn on');
    await settle();
    http()
      .expectOne('/api/auth/mfa/enrolment/confirm')
      .flush({ status: 'signedIn', recoveryCodes: RECOVERY_CODES });
    await answerCsrf('signed-in');
    http().expectOne('/api/auth/me').flush(adminMe());
    await refresh();
    expect(url()).toBe('/login/two-factor');
    click(root(), 'I have saved the codes');
    await refresh();
    expect(url()).toBe('/setup/done');
    await refresh();
    expect(document.activeElement).toBe(root().querySelector('h1'));
  });

  it.each([
    ['the administrator', adminMe()],
    ['somebody else', me({}, 'en')],
  ])('leads %s to the start page when it is opened directly or reloaded', async (_, user) => {
    await openSignedIn('/setup/done', null, user);
    expect(url()).toBe('/');
  });

  it('leads to the welcome page without a session', async () => {
    await openPage('/setup/done');
    expect(url()).toBe('/welcome');
  });

  describe('who can create an account', () => {
    it.each(['open', 'closed'] as const)('saves %s at once', async (mode) => {
      const { root, refresh, radio, chosen, choose } = await open();
      await choose(mode);
      await refresh();
      // The new choice shows, and no second one is possible meanwhile.
      expect(chosen()).toBe(mode);
      expect(radio('invite').disabled).toBe(true);
      expect(button(root(), 'Continue')!.disabled).toBe(false);
      await saved(mode, refresh);
      expect(chosen()).toBe(mode);
      expect(document.activeElement).toBe(radio(mode));
      await vi.waitFor(() => expect(toast()).toMatchObject({ message: 'Saved', tone: 'success' }));
      expect(TestBed.inject(SessionService).config()?.registrationMode).toBe(mode);
    });

    it('leaves the focus where the user has put it meanwhile', async () => {
      const { root, refresh, choose } = await open();
      await choose('open');
      const next = button(root(), 'Continue')!;
      next.focus();
      await saved('open', refresh);
      expect(document.activeElement).toBe(next);
    });

    it('goes back to the first choice', async () => {
      const { refresh, chosen, choose } = await open();
      await choose('closed');
      await saved('closed', refresh);
      await choose('invite');
      await saved('invite', refresh);
      expect(chosen()).toBe('invite');
    });

    it('sends nothing for the active choice', async () => {
      const { choose } = await open();
      await choose('invite');
      http().expectNone(PATCH);
    });

    it('keeps the old choice when it fails, and tries again', async () => {
      const { root, refresh, radio, chosen, choose } = await open();
      await choose('open');
      failWith(PATCH, 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      expect(chosen()).toBe('invite');
      expect(radio('open').checked).toBe(false);
      expect(banner(root())).toBe('Not saved Something went wrong. Try again. Retry');
      click(root(), 'Retry');
      await settle();
      await saved('open', refresh);
      expect(chosen()).toBe('open');
      expect(banner(root())).toBe('');
    });

    it('lets the user continue after a failure', async () => {
      const { root, refresh, choose } = await open();
      await choose('open');
      failWith(PATCH, 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      click(root(), 'Continue');
      await refresh();
      expect(url()).toBe('/');
    });

    it('looks what is true after a lost answer', async () => {
      const { root, refresh, chosen, choose } = await open();
      await choose('open');
      http().expectOne(PATCH).error(new ProgressEvent('error'));
      await settle();
      http()
        .expectOne(GET)
        .flush(registration({ registrationMode: 'open' }));
      await settle();
      http().expectOne('/api/config').error(new ProgressEvent('error'));
      await refresh();
      expect(chosen()).toBe('open');
      expect(banner(root())).toBe('');
    });

    it('says that it is not saved if nobody can tell', async () => {
      const { root, refresh, chosen, choose } = await open();
      await choose('open');
      http().expectOne(PATCH).error(new ProgressEvent('error'));
      await settle();
      await noAnswer(REGISTRATION_URL);
      await refresh();
      expect(chosen()).toBe('invite');
      expect(banner(root())).toContain('Not saved No connection to FinTrack.');
    });

    it('is not saved by itself after signing in again', async () => {
      const { root, refresh, chosen, choose } = await open();
      await choose('open');
      failWith(PATCH, 401, ErrorCode.UNAUTHENTICATED);
      await signInAgain();
      await refresh();
      expect(chosen()).toBe('invite');
      expect(banner(root())).toContain('nothing has been changed yet');
      http().expectNone(PATCH);
    });

    it('says in a toast that it is not saved if the page has been left', async () => {
      const { root, refresh, choose } = await open();
      await choose('open');
      const request = http().expectOne(PATCH);
      click(root(), 'Continue');
      await refresh();
      request.flush(problem(500, ErrorCode.INTERNAL_ERROR), { status: 500, statusText: 'Error' });
      await refresh();
      await vi.waitFor(() => expect(toast()?.tone).toBe('danger'));
      expect(toast()?.message).toBe('Not saved: Something went wrong. Try again.');
    });

    it('is not possible offline; the way on is', async () => {
      const { root, refresh, radio } = await open();
      TestBed.inject(Connectivity).lost();
      await refresh();
      expect(radio('open').disabled).toBe(true);
      const hint = root().querySelector('[role="radiogroup"]')?.getAttribute('aria-describedby');
      expect(textOf(root().querySelector(`#${hint}`))).toContain('You can make changes again');
      click(root(), 'Continue');
      await refresh();
      expect(url()).toBe('/');
      // The app looks whether FinTrack answers again.
      http().match('/api/auth/me');
    });
  });
});
