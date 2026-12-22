import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ErrorCode } from '@fintrack/shared';
import { PnToast } from '@manni2805/pane';
import {
  SHARED_ID,
  answerSwitch,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import { ENROLMENT, RECOVERY_CODES, keptByBrowser } from '../../../testing/mfa';
import {
  LEVEL_1,
  answerCsrf,
  button,
  click,
  failWith,
  fieldOf,
  http,
  me,
  openPage,
  openSignedIn,
  provideTestApp,
  respond,
  settle,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { LanguageService } from '../../i18n/language.service';

const TOKEN = 'A'.repeat(43);

describe('A05 accept an invitation', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp({ routes }) }));
  afterEach(() => http().verify());

  const state = (root: HTMLElement) => textOf(root.querySelector('pn-empty-state'));

  describe('app invitations', () => {
    const preview = (signupAllowed = true) =>
      http().expectOne('/api/invitations/preview').flush({
        kind: 'app',
        expiresAt: '2026-12-17T10:00:00.000Z',
        boundToEmail: true,
        signupAllowed,
      });

    it('removes the token from the address, previews it and signs up with it', async () => {
      const { root, refresh } = await openPage(`/invitation#token=${TOKEN}`);
      expect(TestBed.inject(Location).path(true)).toBe('/invitation');
      await answerCsrf();
      const request = http().expectOne('/api/invitations/preview');
      expect(request.request.body).toEqual({ token: TOKEN });
      request.flush({
        kind: 'app',
        expiresAt: '2026-12-17T10:00:00.000Z',
        boundToEmail: false,
        signupAllowed: true,
      });
      await refresh();
      expect(root.querySelectorAll(LEVEL_1)).toHaveLength(1);
      expect(textOf(root)).toContain('You are invited to use this FinTrack.');
      expect(textOf(root)).toContain('17 December');
      expect(root.innerHTML).not.toContain(TOKEN);

      typeInto(root, 'name', 'Invited Person');
      typeInto(root, 'email', 'invited@example.com');
      typeInto(root, 'password', 'a long enough password');
      click(root, 'Create account');
      await respond(
        refresh,
        '/api/auth/register',
        (url) => {
          const register = http().expectOne(url);
          expect(register.request.body).toMatchObject({ invitationToken: TOKEN, language: 'en' });
          register.flush({ status: 'signedIn' });
        },
        false,
      );
      await answerCsrf('new');
      http().expectOne('/api/auth/me').flush(me());
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/');
    });

    it('shows a mismatching e-mail at the e-mail field', async () => {
      const { root, refresh } = await openPage(`/invitation#token=${TOKEN}`);
      await answerCsrf();
      preview();
      await refresh();
      typeInto(root, 'name', 'Invited Person');
      typeInto(root, 'email', 'other@example.com');
      typeInto(root, 'password', 'a long enough password');
      click(root, 'Create account');
      await respond(
        refresh,
        '/api/auth/register',
        (url) => failWith(url, 403, ErrorCode.INVITATION_EMAIL_MISMATCH),
        false,
      );
      expect(textOf(fieldOf(root, 'email'))).toContain(
        'This invitation is for a different email address.',
      );
    });

    it('shows an invalid invitation as an empty state', async () => {
      const { root, refresh } = await openPage(`/invitation#token=${TOKEN}`);
      await answerCsrf();
      failWith('/api/invitations/preview', 404, ErrorCode.INVITATION_INVALID);
      await refresh();
      expect(state(root)).toContain('This invitation isn’t valid');
      expect(state(root)).toContain(
        'It has expired, was already used or was withdrawn. Ask for a new one.',
      );
      expect(root.querySelector('input')).toBeNull();
      TestBed.inject(LanguageService).use('de');
      await refresh();
      expect(state(root)).toContain('Diese Einladung gilt nicht');
      expect(state(root)).toContain(
        'Sie ist abgelaufen, wurde schon benutzt oder zurückgezogen. Bitte um eine neue.',
      );
      click(root, 'Anmelden');
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/login');
    });

    it('leads a signed-in user from an invalid invitation into FinTrack', async () => {
      const { root, refresh } = await openSignedIn(
        `/invitation#token=${TOKEN}`,
        null,
        me({}, 'en'),
      );
      await answerCsrf();
      failWith('/api/invitations/preview', 404, ErrorCode.INVITATION_INVALID);
      await refresh();
      expect(button(root, 'Sign in')).toBeUndefined();
      click(root, 'Open FinTrack');
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/');
    });

    it('says that there are no new accounts when sign-up is not allowed', async () => {
      const { root, refresh } = await openPage(`/invitation#token=${TOKEN}`);
      await answerCsrf();
      preview(false);
      await refresh();
      expect(root.querySelector('input')).toBeNull();
      expect(textOf(root)).not.toContain('You are invited');
      expect(state(root)).toContain('No new accounts');
      expect(state(root)).toContain('You can’t create a user account on this FinTrack.');
      TestBed.inject(LanguageService).use('de');
      await refresh();
      expect(state(root)).toContain('Keine neuen Konten');
      click(root, 'Anmelden');
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/login');
    });
  });

  describe('household invitations', () => {
    const preview = (signupAllowed = false, inviterName: string | null = 'Erste Person') =>
      http()
        .expectOne('/api/invitations/preview')
        .flush({
          kind: 'household',
          expiresAt: '2026-12-17T10:00:00.000Z',
          boundToEmail: false,
          signupAllowed,
          household: { name: 'Wir zwei', inviterName, canEdit: true },
        });

    async function openAsUser() {
      const page = await openSignedIn(
        `/invitation#token=${TOKEN}`,
        null,
        withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()]),
      );
      await answerCsrf();
      preview();
      await page.refresh();
      return page;
    }

    it('shows who invites into which household with the permission', async () => {
      const { root } = await openAsUser();
      const card = root.querySelector('pn-card');
      expect(textOf(card)).toContain('Erste Person invites you to the household “Wir zwei”.');
      expect(textOf(card)).toContain('Can edit');
      expect(textOf(card)).toContain('Valid until 17 December');
      expect(button(root, 'Join household')?.classList).toContain('pn-btn-filled');
      expect(button(root, 'Not now')?.classList).toContain('pn-btn-plain');
    });

    it('joins the household, reads the session again and opens the start page', async () => {
      const { root, refresh } = await openAsUser();
      const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
      click(root, 'Join household');
      await settle();
      const accept = http().expectOne({ method: 'POST', url: '/api/invitations/accept' });
      expect(accept.request.body).toEqual({ token: TOKEN });
      accept.flush(sharedSummary({ role: 'member' }));
      await settle();
      http()
        .expectOne('/api/auth/me')
        .flush(withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()], SHARED_ID));
      await settle();
      http().expectOne('/api/households').flush([privateSummary(), sharedSummary()]);
      await refresh();
      expect(toast).toHaveBeenCalledWith('You joined “Wir zwei”', { tone: 'success' });
      expect(TestBed.inject(Router).url).toBe('/');
    });

    it('"Not now" opens the start page and sends nothing', async () => {
      const { root, refresh } = await openAsUser();
      click(root, 'Not now');
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/');
    });

    it('says so when the user is already a member (409 ALREADY_MEMBER)', async () => {
      const { root, refresh } = await openAsUser();
      click(root, 'Join household');
      await settle();
      failWith('/api/invitations/accept', 409, ErrorCode.ALREADY_MEMBER);
      await refresh();
      expect(textOf(root)).toContain('You are already a member of “Wir zwei”.');
      expect(button(root, 'Open household')).toBeDefined();
      expect(button(root, 'Join household')).toBeUndefined();
    });

    it('"Open household" makes the household of that name active and opens S13', async () => {
      const { root, refresh } = await openAsUser();
      click(root, 'Join household');
      await settle();
      failWith('/api/invitations/accept', 409, ErrorCode.ALREADY_MEMBER);
      await refresh();
      click(root, 'Open household');
      await settle();
      await answerSwitch(
        withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()], SHARED_ID),
      );
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/household');
      // S13 starts loading the household; this test ends here.
      http().match(() => true);
    });

    it('offers to sign out when the invitation is for another address', async () => {
      const { root, refresh } = await openAsUser();
      click(root, 'Join household');
      await settle();
      failWith('/api/invitations/accept', 403, ErrorCode.INVITATION_EMAIL_MISMATCH);
      await refresh();
      expect(textOf(root)).toContain('This invitation is for a different email address.');
      expect(button(root, 'Sign out')?.classList).toContain('pn-btn-plain');
    });

    it('shows a used or revoked invitation as invalid', async () => {
      const { root, refresh } = await openAsUser();
      click(root, 'Join household');
      await settle();
      failWith('/api/invitations/accept', 404, ErrorCode.INVITATION_INVALID);
      await refresh();
      expect(state(root)).toContain('This invitation isn’t valid');
    });

    it('signed out without sign-up: only "Sign in", and says that the invitation waits', async () => {
      const { root, refresh } = await openPage(`/invitation#token=${TOKEN}`);
      await answerCsrf();
      preview(false, null);
      await refresh();
      expect(textOf(root)).toContain('You are invited to the household “Wir zwei”.');
      expect(textOf(root)).toContain(
        'Sign in to join. On this FinTrack you need an existing user account for that.',
      );
      expect(textOf(root)).toContain('After signing in you come back to this invitation.');
      expect(button(root, 'Sign in')).toBeDefined();
      expect(root.querySelector('input')).toBeNull();
      TestBed.inject(LanguageService).use('de');
      await refresh();
      expect(textOf(root)).toContain(
        'Melde dich an, um beizutreten. In diesem FinTrack brauchst du dafür ein bestehendes Benutzerkonto.',
      );
    });

    it('signed out with sign-up: the account form and "I already have an account"', async () => {
      const { root, refresh } = await openPage(`/invitation#token=${TOKEN}`);
      await answerCsrf();
      preview(true);
      await refresh();
      expect(root.querySelector('input[name="email"]')).not.toBeNull();
      click(root, 'I already have an account');
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/login');
    });

    describe('while signing in', () => {
      const url = () => TestBed.inject(Router).url;

      /** Opens the link signed out, chooses "Sign in" and sends the password. */
      async function signInFromInvitation(status: string) {
        const { harness, root: page, refresh } = await openPage(`/invitation#token=${TOKEN}`);
        await answerCsrf();
        preview(false);
        await refresh();
        click(page, 'Sign in');
        await refresh();
        const root = () => harness.routeNativeElement as HTMLElement;
        typeInto(root(), 'email', 'user@example.com');
        typeInto(root(), 'password', 'my password 123');
        click(root(), 'Sign in');
        await settle();
        http().expectOne('/api/auth/login').flush({ status });
        await settle();
        return { harness, refresh, root };
      }

      const signedInAs = async () => {
        await answerCsrf('signed-in');
        http()
          .expectOne('/api/auth/me')
          .flush(withHouseholds(me({}, 'en'), [privateSummary()]));
        await settle();
      };

      /** The invitation is shown again, now to join; its token went from page to page in memory. */
      async function expectToContinue(page: Awaited<ReturnType<typeof signInFromInvitation>>) {
        await page.refresh();
        expect(url()).toBe('/invitation');
        const request = http().expectOne('/api/invitations/preview');
        expect(request.request.body).toEqual({ token: TOKEN });
        request.flush({
          kind: 'household',
          expiresAt: '2026-12-17T10:00:00.000Z',
          boundToEmail: false,
          signupAllowed: false,
          household: { name: 'Wir zwei', inviterName: 'Erste Person', canEdit: true },
        });
        await page.refresh();
        expect(button(page.root(), 'Join household')).toBeDefined();
        expect(await keptByBrowser()).not.toContain(TOKEN);
      }

      it('continues after the password', async () => {
        const page = await signInFromInvitation('signedIn');
        await signedInAs();
        await expectToContinue(page);
      });

      it('continues after the code of the second factor', async () => {
        const page = await signInFromInvitation('mfaRequired');
        await page.refresh();
        expect(url()).toBe('/login/code');
        typeInto(page.root(), 'code', '123456');
        click(page.root(), 'Sign in');
        await answerCsrf('pending');
        http().expectOne('/api/auth/mfa/verify').flush({ status: 'signedIn' });
        await signedInAs();
        await expectToContinue(page);
      });

      it('continues after a required second factor was set up', async () => {
        const page = await signInFromInvitation('mfaEnrolmentRequired');
        await answerCsrf('pending');
        http().expectOne('/api/auth/mfa/enrolment').flush(ENROLMENT);
        await page.refresh();
        typeInto(page.root(), 'code', '123456');
        click(page.root(), 'Turn on');
        await settle();
        http()
          .expectOne('/api/auth/mfa/enrolment/confirm')
          .flush({ status: 'signedIn', recoveryCodes: RECOVERY_CODES });
        await signedInAs();
        await page.refresh();
        click(page.root(), 'I have saved the codes');
        await expectToContinue(page);
      });

      it('continues when the sign-in expired and starts again', async () => {
        const page = await signInFromInvitation('mfaRequired');
        await page.refresh();
        typeInto(page.root(), 'code', '123456');
        click(page.root(), 'Sign in');
        await answerCsrf('pending');
        failWith('/api/auth/mfa/verify', 401, ErrorCode.MFA_SIGN_IN_EXPIRED);
        await page.refresh();
        expect(url()).toBe('/login');
        typeInto(page.root(), 'email', 'user@example.com');
        typeInto(page.root(), 'password', 'my password 123');
        click(page.root(), 'Sign in');
        await answerCsrf('pre-session');
        http().expectOne('/api/auth/login').flush({ status: 'signedIn' });
        await signedInAs();
        await expectToContinue(page);
      });

      it('Back on the sign-in page returns to the invitation', async () => {
        const { harness, root, refresh } = await openPage(`/invitation#token=${TOKEN}`);
        await answerCsrf();
        preview(false);
        await refresh();
        click(root, 'Sign in');
        await refresh();
        (harness.routeNativeElement as HTMLElement)
          .querySelector<HTMLButtonElement>('button[aria-label="Back"]')!
          .click();
        await refresh();
        expect(url()).toBe('/invitation');
        preview(false);
        await refresh();
        expect(textOf(harness.routeNativeElement)).toContain('Wir zwei');
      });

      it('is forgotten when the user leaves the sign-in pages', async () => {
        const { harness, root, refresh } = await openPage(`/invitation#token=${TOKEN}`);
        await answerCsrf();
        preview(false);
        await refresh();
        click(root, 'Sign in');
        await refresh();
        await harness.navigateByUrl('/welcome');
        await harness.navigateByUrl('/invitation');
        await refresh();
        http().expectNone('/api/invitations/preview');
        expect(textOf(harness.routeNativeElement)).toContain('This invitation isn’t valid');
      });

      it('signing up accepts the invitation itself; the set-up then leads to the start page', async () => {
        const { harness, root, refresh } = await openPage(`/invitation#token=${TOKEN}`);
        await answerCsrf();
        preview(true);
        await refresh();
        typeInto(root, 'name', 'Invited Person');
        typeInto(root, 'email', 'invited@example.com');
        typeInto(root, 'password', 'a long enough password');
        click(root, 'Create account');
        await settle();
        const register = http().expectOne('/api/auth/register');
        expect(register.request.body).toMatchObject({ invitationToken: TOKEN });
        register.flush({ status: 'mfaEnrolmentRequired' });
        await answerCsrf('pending');
        http().expectOne('/api/auth/mfa/enrolment').flush(ENROLMENT);
        await refresh();
        const page = harness.routeNativeElement as HTMLElement;
        expect(url()).toBe('/login/two-factor');
        typeInto(page, 'code', '123456');
        click(page, 'Turn on');
        await settle();
        http()
          .expectOne('/api/auth/mfa/enrolment/confirm')
          .flush({ status: 'signedIn', recoveryCodes: RECOVERY_CODES });
        await signedInAs();
        await refresh();
        click(page, 'I have saved the codes');
        await refresh();
        expect(url()).toBe('/');
      });
    });
  });
});
