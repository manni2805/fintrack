import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ErrorCode } from '@fintrack/shared';
import { withoutLoadingStates } from '../../../testing/loading-states';
import {
  LEVEL_1,
  answerCsrf,
  button,
  click,
  expectAnnouncedEachTime,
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

describe('signing in: A03 sign-in, A04 forgot password', () => {
  withoutLoadingStates();
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp({ routes }) }));
  afterEach(() => http().verify());

  it.each([
    ['A02', '/register', ['Create account', 'I already have an account']],
    ['A03', '/login', ['Sign in', 'Forgot password?', 'Create new account']],
    ['A04', '/forgot-password', ['Send link']],
  ])('%s stacks its buttons large and full-width, the primary first', async (_, url, labels) => {
    const { root } = await openPage(url, { registrationMode: 'open', mailEnabled: true });
    const buttons = [...root.querySelectorAll('.pn-btn')];
    expect(buttons.map((b) => textOf(b))).toEqual(labels);
    expect(buttons[0]?.classList).toContain('pn-btn-filled');
    for (const b of buttons) {
      expect(b.classList).toContain('pn-btn-lg');
      expect(b.classList).toContain('pn-btn-block');
    }
  });

  it.each([
    ['A02', '/register', ['name', 'email', 'password']],
    ['A03', '/login', ['email', 'password']],
    ['A04', '/forgot-password', ['email']],
  ])('%s shows an icon in each of its fields', async (_, url, names) => {
    const { root } = await openPage(url, { registrationMode: 'open', mailEnabled: true });
    for (const name of names) expect(fieldOf(root, name).querySelector('pn-icon')).not.toBeNull();
  });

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
      expect(focused()).toBe('Sign in');
    });

    it('does not send an empty password, which would count as a wrong one', async () => {
      const { root } = await openPage('/login');
      typeInto(root, 'email', 'user@example.com');
      await expectAnnouncedEachTime(root, 'Fill in this field.', () => click(root, 'Sign in'));
      http().expectNone('/api/auth/csrf');
      http().expectNone('/api/auth/login');
      expect(textOf(fieldOf(root, 'password'))).toContain('Fill in this field.');
      expect(textOf(fieldOf(root, 'email'))).not.toContain('Fill in this field.');
      expect(document.activeElement).toBe(root.querySelector('input[name="password"]'));
    });

    it('starts with the e-mail when both fields are empty', async () => {
      const { root, refresh } = await openPage('/login');
      click(root, 'Sign in');
      await refresh();
      expect(textOf(fieldOf(root, 'email'))).toContain('Fill in this field.');
      expect(textOf(fieldOf(root, 'password'))).toContain('Fill in this field.');
      expect(document.activeElement).toBe(root.querySelector('input[name="email"]'));
    });

    describe('for a deactivated account', () => {
      const refuse = async () => {
        const page = await openPage('/login');
        fill(page.root);
        click(page.root, 'Sign in');
        await respond(page.refresh, '/api/auth/login', (url) =>
          failWith(url, 403, ErrorCode.ACCOUNT_DEACTIVATED),
        );
        return page;
      };
      const value = (root: HTMLElement, name: string) =>
        root.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.value;

      it('says so above the fields, keeps the e-mail and empties the password', async () => {
        const { root } = await refuse();
        const banner = root.querySelector('pn-banner')!;
        expect(textOf(banner)).toBe(
          'This user account is deactivated. Contact the administrator of this FinTrack.',
        );
        expect(banner.outerHTML).toContain('pn-banner-warning');
        expect(root.querySelector('form')!.contains(banner)).toBe(false);
        expect(root.querySelectorAll('pn-banner')).toHaveLength(1);
        expect(textOf(root.querySelector('form [role="alert"]'))).toBe(textOf(banner));
        expect(value(root, 'email')).toBe('user@example.com');
        expect(value(root, 'password')).toBe('');
        expect(focused()).toBe('Sign in');
        expect(TestBed.inject(Router).url).toBe('/login');
      });

      it('says it in German', async () => {
        const { root, refresh } = await refuse();
        TestBed.inject(LanguageService).use('de');
        await refresh();
        expect(textOf(root.querySelector('pn-banner'))).toBe(
          'Dieses Benutzerkonto ist deaktiviert. Wende dich an den Administrator dieses FinTrack.',
        );
      });

      it('says nothing about it after a wrong password', async () => {
        const { root, refresh } = await refuse();
        fill(root, 'wrong one 12345');
        click(root, 'Sign in');
        await respond(
          refresh,
          '/api/auth/login',
          (url) => failWith(url, 401, ErrorCode.INVALID_CREDENTIALS),
          false,
        );
        expect(textOf(root)).not.toContain('deactivated');
        expect(textOf(root)).toContain('Email or password is incorrect.');
      });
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
        http().expectOne(url).flush({ status: 'signedIn' }),
      );
      await answerCsrf('signed-in');
      http().expectOne('/api/auth/me').flush(me());
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/');
    });

    it.each([
      [
        'invite',
        'New accounts here are by invitation only.',
        'Ein neues Konto gibt es hier nur mit Einladung.',
      ],
      [
        'closed',
        'Sign-up is closed on this FinTrack.',
        'Neue Konten sind in diesem FinTrack derzeit nicht möglich.',
      ],
    ] as const)('in mode %s says so instead of “Create new account”', async (mode, en, de) => {
      const { root, refresh } = await openPage('/login', { registrationMode: mode });
      expect(button(root, 'Create new account')).toBeUndefined();
      expect(textOf(root)).toContain(en);
      TestBed.inject(LanguageService).use('de');
      await refresh();
      expect(textOf(root)).toContain(de);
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

    it('with mail sends the address and confirms in the same words for every address', async () => {
      const { root, refresh } = await openPage('/forgot-password', { mailEnabled: true });
      expect(root.querySelectorAll(LEVEL_1)).toHaveLength(1);
      typeInto(root, 'email', 'user@example.com');
      click(root, 'Send link');
      await respond(refresh, '/api/auth/password/forgot', (url) => {
        const request = http().expectOne(url);
        expect(request.request.method).toBe('POST');
        expect(request.request.body).toEqual({ email: 'user@example.com' });
        request.flush(null, { status: 204, statusText: 'No Content' });
      });
      expect(textOf(root)).toContain('Check your inbox');
      expect(textOf(root)).toContain(
        'If an account exists for this address, we’ve sent it a link to set a new password. The link works for 30 minutes.',
      );
      expect(root.querySelector('input')).toBeNull();
      click(root, 'Back to sign-in');
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/login');
    });

    it('with mail shows an invalid address at the field', async () => {
      const { root, refresh } = await openPage('/forgot-password', { mailEnabled: true });
      typeInto(root, 'email', 'nope');
      click(root, 'Send link');
      await respond(refresh, '/api/auth/password/forgot', (url) =>
        failWith(url, 400, ErrorCode.VALIDATION_FAILED, { errors: { email: field('IS_EMAIL') } }),
      );
      expect(textOf(fieldOf(root, 'email'))).toContain(
        'Enter an email address such as name@example.com.',
      );
      expect(textOf(root)).not.toContain('Check your inbox');
      expect(focused()).toBe('email');
    });

    it('says at the field when mail was turned off meanwhile (MAIL_DISABLED)', async () => {
      const { root, refresh } = await openPage('/forgot-password', { mailEnabled: true });
      typeInto(root, 'email', 'user@example.com');
      click(root, 'Send link');
      await respond(refresh, '/api/auth/password/forgot', (url) =>
        failWith(url, 400, ErrorCode.VALIDATION_FAILED, {
          errors: { email: field('MAIL_DISABLED') },
        }),
      );
      expect(textOf(fieldOf(root, 'email'))).toContain(
        'This FinTrack can’t send email. Ask the administrator.',
      );
    });

    it('with mail shows the waiting time of a 429 and keeps the form', async () => {
      const { root, refresh } = await openPage('/forgot-password', { mailEnabled: true });
      typeInto(root, 'email', 'user@example.com');
      click(root, 'Send link');
      await respond(refresh, '/api/auth/password/forgot', (url) =>
        failWith(url, 429, ErrorCode.RATE_LIMITED, { headers: { 'Retry-After': '1800' } }),
      );
      expect(textOf(root.querySelector('pn-banner'))).toContain('Try again in 30 minutes.');
      expect(root.querySelector('input[name="email"]')).not.toBeNull();
      expect(focused()).toBe('Send link');
    });
  });
});
