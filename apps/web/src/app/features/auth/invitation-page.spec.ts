import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ErrorCode } from '@fintrack/shared';
import {
  LEVEL_1,
  answerCsrf,
  click,
  failWith,
  fieldOf,
  http,
  me,
  openPage,
  provideTestApp,
  respond,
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
});
