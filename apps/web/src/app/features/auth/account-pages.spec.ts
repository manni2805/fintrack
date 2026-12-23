import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ErrorCode } from '@fintrack/shared';
import { withoutLoadingStates } from '../../../testing/loading-states';
import { ENROLMENT } from '../../../testing/mfa';
import {
  LEVEL_1,
  answerCsrf,
  click,
  failWith,
  field,
  fieldOf,
  focused,
  http,
  me,
  openPage,
  provideTestApp,
  respond,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { LanguageService } from '../../i18n/language.service';

describe('creating an account: A00 instance setup, A02 sign-up', () => {
  withoutLoadingStates();
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp({ routes }) }));
  afterEach(() => http().verify());

  describe('A00 instance setup', () => {
    const fill = (root: HTMLElement) => {
      typeInto(root, 'name', 'Admin');
      typeInto(root, 'email', 'admin@example.com');
      typeInto(root, 'password', 'a long enough password');
    };

    it('shows the warning, the registration mode and the form', async () => {
      const { root } = await openPage('/setup', { setupRequired: true });
      expect(textOf(root.querySelector('h1'))).toBe('Set up FinTrack');
      expect(root.querySelectorAll(LEVEL_1)).toHaveLength(1);
      expect(root.querySelector('.pn-banner-warning')).not.toBeNull();
      expect(textOf(root)).toContain('Whoever completes it first becomes the administrator.');
      expect(textOf(root)).toContain('New accounts: only with an invitation.');
      expect(root.querySelector('ft-password-rules')).not.toBeNull();
    });

    it('creates the admin and says what the role means (A08)', async () => {
      const { root, refresh } = await openPage('/setup', { setupRequired: true });
      fill(root);
      click(root, 'Create administrator account');
      await respond(refresh, '/api/setup', (url) => {
        const request = http().expectOne(url);
        expect(request.request.body).toEqual({
          name: 'Admin',
          email: 'admin@example.com',
          password: 'a long enough password',
          language: 'en',
        });
        request.flush({ status: 'signedIn' });
      });
      await answerCsrf('admin');
      http()
        .expectOne('/api/auth/me')
        .flush(me({ isInstanceAdmin: true }));
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/setup/done');
    });

    it('leads to the set-up of a required second factor (A07)', async () => {
      const { root, refresh } = await openPage('/setup', { setupRequired: true });
      fill(root);
      click(root, 'Create administrator account');
      await respond(refresh, '/api/setup', (url) =>
        http().expectOne(url).flush({ status: 'mfaEnrolmentRequired' }),
      );
      expect(TestBed.inject(Router).url).toBe('/login/two-factor');
      await answerCsrf('pending');
      http().expectOne('/api/auth/mfa/enrolment').flush(ENROLMENT);
    });

    it('shows field errors of the API at the fields', async () => {
      const { root, refresh } = await openPage('/setup', { setupRequired: true });
      fill(root);
      click(root, 'Create administrator account');
      await respond(refresh, '/api/setup', (url) =>
        failWith(url, 400, ErrorCode.VALIDATION_FAILED, {
          errors: { email: field('IS_EMAIL'), password: field('PASSWORD_TOO_COMMON') },
        }),
      );
      expect(textOf(fieldOf(root, 'email'))).toContain('Enter an email address');
      expect(textOf(fieldOf(root, 'password'))).toContain('This password is too common.');
      expect(root.querySelector('input[name="password"]')?.getAttribute('aria-invalid')).toBe(
        'true',
      );
      expect(textOf(fieldOf(root, 'name'))).not.toContain('Fill in');
      expect(focused()).toBe('email');
    });

    it('says when someone else finished the setup and leads to sign-in', async () => {
      const { root, refresh } = await openPage('/setup', { setupRequired: true });
      fill(root);
      click(root, 'Create administrator account');
      await respond(refresh, '/api/setup', (url) =>
        failWith(url, 409, ErrorCode.SETUP_ALREADY_COMPLETED),
      );
      expect(textOf(root)).toContain('This FinTrack is already set up.');
      click(root, 'Sign in');
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/login');
    });
  });

  describe('A02 sign-up', () => {
    const fill = (root: HTMLElement) => {
      typeInto(root, 'name', 'New Person');
      typeInto(root, 'email', 'new@example.com');
      typeInto(root, 'password', 'a long enough password');
    };

    it('shows an e-mail that is taken at the e-mail field', async () => {
      const { root, refresh } = await openPage('/register', { registrationMode: 'open' });
      expect(root.querySelectorAll(LEVEL_1)).toHaveLength(1);
      fill(root);
      click(root, 'Create account');
      await respond(refresh, '/api/auth/register', (url) =>
        failWith(url, 409, ErrorCode.EMAIL_TAKEN),
      );
      expect(textOf(fieldOf(root, 'email'))).toContain(
        'There is already an account for this email.',
      );
      expect(focused()).toBe('email');
    });

    it('leads to the set-up of a required second factor (A07)', async () => {
      const { root, refresh } = await openPage('/register', { registrationMode: 'open' });
      fill(root);
      click(root, 'Create account');
      await respond(refresh, '/api/auth/register', (url) =>
        http().expectOne(url).flush({ status: 'mfaEnrolmentRequired' }),
      );
      expect(TestBed.inject(Router).url).toBe('/login/two-factor');
      await answerCsrf('pending');
      http().expectOne('/api/auth/mfa/enrolment').flush(ENROLMENT);
    });

    it('shows REGISTRATION_CLOSED as a message of the form', async () => {
      const { root, refresh } = await openPage('/register', { registrationMode: 'open' });
      fill(root);
      click(root, 'Create account');
      await respond(refresh, '/api/auth/register', (url) =>
        failWith(url, 403, ErrorCode.REGISTRATION_CLOSED),
      );
      expect(textOf(root.querySelector('pn-banner'))).toContain('Signing up isn’t possible');
      expect(focused()).toBe('Create account');
    });

    it.each(['invite', 'closed'] as const)(
      'says in mode %s that there are no new accounts, and leads to the sign-in',
      async (registrationMode) => {
        const { root, refresh } = await openPage('/register', { registrationMode });
        expect(TestBed.inject(Router).url).toBe('/register');
        expect(root.querySelector('input')).toBeNull();
        const text = () => textOf(root.querySelector('pn-empty-state'));
        expect(text()).toContain('No new accounts');
        expect(text()).toContain('You can’t create a user account on this FinTrack.');
        TestBed.inject(LanguageService).use('de');
        await refresh();
        expect(text()).toContain('Keine neuen Konten');
        expect(text()).toContain('In diesem FinTrack kannst du kein Benutzerkonto anlegen.');
        click(root, 'Anmelden');
        await refresh();
        expect(TestBed.inject(Router).url).toBe('/login');
      },
    );

    it('signs up without an invitation token and opens the start page', async () => {
      const { root, refresh } = await openPage('/register', { registrationMode: 'open' });
      fill(root);
      click(root, 'Create account');
      await respond(refresh, '/api/auth/register', (url) => {
        const request = http().expectOne(url);
        expect(request.request.body).toEqual({
          name: 'New Person',
          email: 'new@example.com',
          password: 'a long enough password',
          language: 'en',
        });
        request.flush({ status: 'signedIn' });
      });
      await answerCsrf('new');
      http().expectOne('/api/auth/me').flush(me());
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/');
    });
  });
});
