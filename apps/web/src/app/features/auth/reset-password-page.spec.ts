import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ErrorCode } from '@fintrack/shared';
import {
  LEVEL_1,
  click,
  failWith,
  field,
  fieldOf,
  focused,
  http,
  openPage,
  provideTestApp,
  respond,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';

const TOKEN = 'A'.repeat(43);

describe('A04 reset password from a link', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp({ routes }) }));
  afterEach(() => http().verify());

  describe('A04 new password from a reset link', () => {
    it('removes the token from the address and sends it only to the API', async () => {
      const { root, refresh } = await openPage(`/reset-password#token=${TOKEN}`);
      expect(TestBed.inject(Location).path(true)).toBe('/reset-password');
      expect(root.innerHTML).not.toContain(TOKEN);
      expect(root.querySelectorAll(LEVEL_1)).toHaveLength(1);

      typeInto(root, 'password', 'a brand new password');
      click(root, 'Set password');
      await respond(refresh, '/api/auth/password/reset', (url) => {
        const request = http().expectOne(url);
        expect(request.request.body).toEqual({ token: TOKEN, password: 'a brand new password' });
        request.flush(null, { status: 204, statusText: 'No Content' });
      });
      expect(textOf(root)).toContain('Password changed');
      click(root, 'Sign in');
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/login');
    });

    it('shows a password that is too short at the field and keeps the link', async () => {
      const { root, refresh } = await openPage(`/reset-password#token=${TOKEN}`);
      typeInto(root, 'password', 'short');
      click(root, 'Set password');
      await respond(refresh, '/api/auth/password/reset', (url) =>
        failWith(url, 400, ErrorCode.VALIDATION_FAILED, {
          errors: { password: field('PASSWORD_TOO_SHORT', { min: 12 }) },
        }),
      );
      expect(textOf(fieldOf(root, 'password'))).toContain('Use at least 12 characters.');
      expect(focused()).toBe('password');
    });

    it('shows "Link expired" for an invalid link', async () => {
      const { root, refresh } = await openPage(`/reset-password#token=${TOKEN}`);
      typeInto(root, 'password', 'a brand new password');
      click(root, 'Set password');
      await respond(refresh, '/api/auth/password/reset', (url) =>
        failWith(url, 404, ErrorCode.RESET_TOKEN_INVALID),
      );
      expect(textOf(root)).toContain('Link expired');
      expect(root.querySelector('input')).toBeNull();
    });

    it('shows "Link expired" at once without a token', async () => {
      const { root } = await openPage('/reset-password');
      expect(textOf(root)).toContain('Link expired');
      expect(textOf(root)).toContain(
        'Ask the administrator of this FinTrack for a new reset link.',
      );
    });

    it('with mail offers to request a new link when it has expired', async () => {
      const { root, refresh } = await openPage('/reset-password', { mailEnabled: true });
      expect(textOf(root)).toContain('This link is no longer valid. Request a new one.');
      click(root, 'Request new link');
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/forgot-password');
    });
  });
});
