import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ErrorCode } from '@fintrack/shared';
import { PnToast } from '@manni2805/pane';
import {
  SHARED_ID,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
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

const TOKEN = 'A'.repeat(43);

describe('A05 accept an invitation', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp({ routes }) }));
  afterEach(() => http().verify());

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
          register.flush(null, { status: 204, statusText: 'No Content' });
        },
        false,
      );
      await answerCsrf('new');
      http().expectOne('/api/auth/me').flush(me());
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/more');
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
      expect(textOf(root.querySelector('pn-empty-state'))).toContain(
        'This invitation is no longer valid',
      );
      expect(root.querySelector('input')).toBeNull();
    });

    it('offers no form when sign-up is not allowed', async () => {
      const { root, refresh } = await openPage(`/invitation#token=${TOKEN}`);
      await answerCsrf();
      preview(false);
      await refresh();
      expect(root.querySelector('input')).toBeNull();
      expect(textOf(root)).toContain('Signing up isn’t possible on this FinTrack right now.');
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
      expect(TestBed.inject(Router).url).toBe('/more');
    });

    it('"Not now" opens the start page and sends nothing', async () => {
      const { root, refresh } = await openAsUser();
      click(root, 'Not now');
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/more');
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
      const patch = http().expectOne({ method: 'PATCH', url: '/api/me/preferences' });
      expect(patch.request.body).toEqual({ activeHouseholdId: SHARED_ID });
      patch.flush({ ...me().preferences, activeHouseholdId: SHARED_ID });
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
      expect(textOf(root.querySelector('pn-empty-state'))).toContain(
        'This invitation is no longer valid',
      );
    });

    it('signed out without sign-up: only "Sign in", and says to open the link again', async () => {
      const { root, refresh } = await openPage(`/invitation#token=${TOKEN}`);
      await answerCsrf();
      preview(false, null);
      await refresh();
      expect(textOf(root)).toContain('You are invited to the household “Wir zwei”.');
      expect(textOf(root)).toContain('Sign in to accept this invitation.');
      expect(textOf(root)).toContain('open the invitation link again');
      expect(button(root, 'Sign in')).toBeDefined();
      expect(root.querySelector('input')).toBeNull();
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
  });
});
