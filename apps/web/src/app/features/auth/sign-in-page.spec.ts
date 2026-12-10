import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ErrorCode } from '@fintrack/shared';
import {
  LEVEL_1,
  answerCsrf,
  button,
  click,
  failWith,
  http,
  me,
  openPage,
  provideTestApp,
  respond,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';

describe('signing in: A03 sign-in, A04 forgot password', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp({ routes }) }));
  afterEach(() => http().verify());

  describe('A03 sign-in', () => {
    const fill = (root: HTMLElement, password = 'my password 123') => {
      typeInto(root, 'email', 'user@example.com');
      typeInto(root, 'password', password);
    };

    it('shows one message for wrong credentials, not at a field', async () => {
      const { root, refresh } = await openPage('/login');
      expect(root.querySelectorAll(LEVEL_1)).toHaveLength(1);
      fill(root);
      click(root, 'Sign in');
      await respond(refresh, '/api/auth/login', (url) =>
        failWith(url, 401, ErrorCode.INVALID_CREDENTIALS),
      );
      expect(textOf(root.querySelector('pn-banner'))).toContain('Email or password is incorrect.');
      expect(root.querySelector('input[aria-invalid="true"]')).toBeNull();
    });

    it('shows the waiting time of a 429', async () => {
      const { root, refresh } = await openPage('/login');
      fill(root);
      click(root, 'Sign in');
      await respond(refresh, '/api/auth/login', (url) =>
        failWith(url, 429, ErrorCode.RATE_LIMITED, { headers: { 'Retry-After': '120' } }),
      );
      expect(textOf(root.querySelector('pn-banner'))).toContain('Try again in 2 minutes.');
    });

    it('signs in and opens the start page', async () => {
      const { root, refresh } = await openPage('/login');
      fill(root);
      click(root, 'Sign in');
      await respond(refresh, '/api/auth/login', (url) =>
        http().expectOne(url).flush(null, { status: 204, statusText: 'No Content' }),
      );
      await answerCsrf('signed-in');
      http().expectOne('/api/auth/me').flush(me());
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/more');
    });

    it('offers "Create new account" only in registration mode open', async () => {
      expect(button((await openPage('/login')).root, 'Create new account')).toBeUndefined();
    });

    it('offers "Forgot password?"', async () => {
      const { root, refresh } = await openPage('/login', { registrationMode: 'open' });
      expect(button(root, 'Create new account')).toBeDefined();
      click(root, 'Forgot password?');
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/forgot-password');
    });
  });

  describe('A04 forgot password', () => {
    it('without mail tells to ask the administrator for a reset link', async () => {
      const { root } = await openPage('/forgot-password', { mailEnabled: false });
      expect(root.querySelectorAll(LEVEL_1)).toHaveLength(1);
      expect(textOf(root)).toContain('Ask the administrator of this FinTrack for a reset link.');
      expect(root.querySelector('input')).toBeNull();
    });
  });
});
