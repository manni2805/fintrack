import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ErrorCode } from '@fintrack/shared';
import { firstValueFrom } from 'rxjs';
import {
  MemoryStorage,
  answerCsrf,
  failWith,
  field,
  http,
  me,
  provideTestApp,
  settle,
  startSession,
} from '../../../testing/test-app';
import { LANGUAGE_STORAGE_KEY, LanguageService } from '../../i18n/language.service';
import { Connectivity } from '../network/connectivity';
import { OfflineCache } from '../offline/offline-cache';
import { ThemeService } from '../theme/theme.service';
import { SessionService } from './session.service';

describe('SessionService', () => {
  let languageStorage: MemoryStorage;

  beforeEach(() => {
    languageStorage = new MemoryStorage();
    TestBed.configureTestingModule({
      providers: provideTestApp({ languageStorage, deviceLanguage: 'en-GB' }),
    });
  });
  afterEach(() => http().verify());

  const session = () => TestBed.inject(SessionService);

  it('starts signed out when /api/auth/me answers 401', async () => {
    await startSession({}, null);
    expect(session().config()?.registrationMode).toBe('invite');
    expect(session().user()).toBeNull();
  });

  it('counts the sessions that begin, but not a user who is only read again', async () => {
    await startSession({}, me());
    expect(session().begun()).toBe(1);
    const again = session().refresh();
    http().expectOne('/api/auth/me').flush(me());
    await again;
    expect(session().begun()).toBe(1);
    const other = session().refresh();
    http()
      .expectOne('/api/auth/me')
      .flush(me({ id: '99999999-9999-4999-8999-999999999999' }));
    await other;
    expect(session().begun()).toBe(2);
  });

  it('asks for no user while the instance needs its setup', async () => {
    await startSession({ setupRequired: true }, null);
    expect(session().config()?.setupRequired).toBe(true);
    http().expectNone('/api/auth/me');
  });

  it('is unavailable when the configuration cannot be loaded', async () => {
    const started = session().start();
    await settle();
    http().expectOne('/api/config').flush('down', { status: 502, statusText: 'Bad Gateway' });
    await started;
    expect(session().unavailable()).toBe(true);
  });

  it('reads a changed configuration once FinTrack is back, if there was no answer', async () => {
    await startSession({}, null);
    const connectivity = TestBed.inject(Connectivity);
    const comeBack = () => {
      connectivity.lost();
      connectivity.reached();
    };
    comeBack();
    http().expectNone('/api/config');

    const refreshed = session().refreshConfig();
    http().expectOne('/api/config').error(new ProgressEvent('error'));
    await refreshed;
    expect(session().config()?.registrationMode).toBe('invite');
    comeBack();
    http()
      .expectOne('/api/config')
      .flush({ ...session().config(), registrationMode: 'closed' });
    await settle();
    expect(session().config()?.registrationMode).toBe('closed');
    comeBack();
    http().expectNone('/api/config');
  });

  it('applies the account language for the session without writing fintrack-lang', async () => {
    languageStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
    await startSession({}, me({}, 'de'));
    expect(TestBed.inject(LanguageService).lang()).toBe('de');
    expect(languageStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('en');
  });

  it('applies the account appearance', async () => {
    const user = me();
    user.preferences.theme = 'dark';
    user.preferences.accent = 'berry';
    await startSession({}, user);
    expect(TestBed.inject(ThemeService).appearance()).toEqual({
      theme: 'dark',
      accent: 'berry',
      palette: 'standard',
    });
  });

  it('signs in, refreshes the CSRF token of the new session and loads the user', async () => {
    await startSession({}, null);
    const signedIn = session().signIn('user@example.com', 'correct horse battery');
    await answerCsrf('pre-session');
    const login = http().expectOne({ method: 'POST', url: '/api/auth/login' });
    expect(login.request.body).toEqual({
      email: 'user@example.com',
      password: 'correct horse battery',
    });
    login.flush({ status: 'signedIn' });
    await answerCsrf('signed-in');
    http().expectOne('/api/auth/me').flush(me());
    await signedIn;
    expect(session().user()?.email).toBe('user@example.com');

    const patch = firstValueFrom(TestBed.inject(HttpClient).patch('/api/me', { name: 'x' }));
    await settle();
    const request = http().expectOne('/api/me');
    expect(request.request.headers.get('X-CSRF-Token')).toBe('signed-in');
    request.flush(me().user);
    await patch;
  });

  it('reports wrong credentials as ApiError and stays signed out', async () => {
    await startSession({}, null);
    const signedIn = session().signIn('user@example.com', 'wrong password!');
    await answerCsrf();
    failWith('/api/auth/login', 401, ErrorCode.INVALID_CREDENTIALS);
    await expect(signedIn).rejects.toMatchObject({ code: ErrorCode.INVALID_CREDENTIALS });
    expect(session().user()).toBeNull();
  });

  describe('with a second factor (ADR 0024)', () => {
    /** Signs in with the password; the answer is `status`. */
    async function password(status: string, csrf = true): Promise<string> {
      const answer = session().signIn('user@example.com', 'correct horse battery');
      if (csrf) await answerCsrf('pre-session');
      else await settle();
      http().expectOne('/api/auth/login').flush({ status });
      return answer;
    }

    it.each(['mfaRequired', 'mfaEnrolmentRequired'])(
      'keeps %s as the pending step: nobody is signed in, the next request has a new token',
      async (status) => {
        await startSession({}, null);
        await expect(password(status)).resolves.toBe(status);
        expect(session().pendingStep()).toBe(status);
        expect(session().user()).toBeNull();
        http().expectNone('/api/auth/me');

        const again = session().signIn('user@example.com', 'correct horse battery');
        await answerCsrf('pending');
        const login = http().expectOne('/api/auth/login');
        expect(login.request.headers.get('X-CSRF-Token')).toBe('pending');
        login.flush({ status });
        await again;
      },
    );

    it('a right code signs in: new token, the user, no pending step any more', async () => {
      await startSession({}, null);
      await password('mfaRequired');
      const verified = session().verifyCode('123456');
      await answerCsrf('pending');
      const verify = http().expectOne({ method: 'POST', url: '/api/auth/mfa/verify' });
      expect(verify.request.body).toEqual({ code: '123456' });
      expect(verify.request.headers.get('X-CSRF-Token')).toBe('pending');
      verify.flush({ status: 'signedIn' });
      await answerCsrf('signed-in');
      http().expectOne('/api/auth/me').flush(me());
      await verified;
      expect(session().user()?.email).toBe('user@example.com');
      expect(session().pendingStep()).toBeNull();
    });

    it('keeps the pending step after a wrong code', async () => {
      await startSession({}, null);
      await password('mfaRequired');
      const verified = session().verifyCode('000000');
      await answerCsrf('pending');
      failWith('/api/auth/mfa/verify', 400, ErrorCode.VALIDATION_FAILED, {
        errors: { code: field('MFA_CODE_INVALID') },
      });
      await expect(verified).rejects.toMatchObject({ status: 400 });
      expect(session().pendingStep()).toBe('mfaRequired');
    });

    it('drops an expired sign-in, also when the token of its session is gone first', async () => {
      await startSession({}, null);
      await password('mfaRequired');
      const verified = session().verifyCode('123456');
      await answerCsrf('pending');
      failWith('/api/auth/mfa/verify', 403, ErrorCode.CSRF_INVALID);
      await answerCsrf('fresh');
      failWith('/api/auth/mfa/verify', 401, ErrorCode.MFA_SIGN_IN_EXPIRED);
      await expect(verified).rejects.toMatchObject({ code: ErrorCode.MFA_SIGN_IN_EXPIRED });
      expect(session().pendingStep()).toBeNull();
      expect(session().takeSignInNote()).toBe('expired');
    });

    it('hands the address of an expired sign-in to A03, once', async () => {
      await startSession({}, null);
      await password('mfaRequired');
      session().dropPendingSignIn('expired');
      expect(session().takeSignInEmail()).toBe('user@example.com');
      expect(session().takeSignInEmail()).toBeNull();
    });

    it('forgets the address when the user leaves, starts again or signs out', async () => {
      await startSession({}, null);
      await password('mfaRequired');
      session().dropPendingSignIn();
      expect(session().takeSignInEmail()).toBeNull();

      await password('mfaRequired');
      session().dropPendingSignIn('expired');
      session().endLocally();
      expect(session().takeSignInEmail()).toBeNull();
    });

    it('forgets the address after the sign-in', async () => {
      await startSession({}, null);
      await password('mfaRequired');
      const verified = session().verifyCode('123456');
      await answerCsrf('pending');
      http().expectOne('/api/auth/mfa/verify').flush({ status: 'signedIn' });
      await answerCsrf('signed-in');
      http().expectOne('/api/auth/me').flush(me());
      await verified;
      session().dropPendingSignIn('expired');
      expect(session().takeSignInEmail()).toBeNull();
    });

    it('drops the pending step when the user leaves; the next token is a new one', async () => {
      await startSession({}, null);
      await password('mfaRequired');
      session().dropPendingSignIn();
      expect(session().pendingStep()).toBeNull();
      expect(session().takeSignInNote()).toBeNull();
      const again = password('signedIn');
      await settle();
      await answerCsrf('new');
      http().expectOne('/api/auth/me').flush(me());
      await expect(again).resolves.toBe('signedIn');
    });

    it('hands over the note for A03 once', async () => {
      await startSession({}, null);
      session().dropPendingSignIn('required');
      expect(session().takeSignInNote()).toBe('required');
      expect(session().takeSignInNote()).toBeNull();
    });
  });

  it('sends the active language with the setup', async () => {
    await startSession({ setupRequired: true }, null);
    TestBed.inject(LanguageService).use('de');
    const done = session().setUp({
      name: 'Admin',
      email: 'admin@example.com',
      password: 'x'.repeat(12),
    });
    await answerCsrf();
    const request = http().expectOne('/api/setup');
    expect(request.request.body).toEqual({
      name: 'Admin',
      email: 'admin@example.com',
      password: 'x'.repeat(12),
      language: 'de',
    });
    request.flush({ status: 'signedIn' });
    await answerCsrf('admin');
    http()
      .expectOne('/api/auth/me')
      .flush(me({ isInstanceAdmin: true }));
    await done;
    expect(session().config()?.setupRequired).toBe(false);
    expect(session().user()?.isInstanceAdmin).toBe(true);
  });

  it('signs out: clears the user, the CSRF token and the offline cache, keeps the appearance', async () => {
    await startSession({}, me({}, 'de'));
    const clear = vi.spyOn(TestBed.inject(OfflineCache), 'clear');
    const ended = vi.fn();
    session().ended.subscribe(ended);
    TestBed.inject(ThemeService).setAccent('violet');

    const out = session().signOut();
    await answerCsrf('signed-in');
    http().expectOne('/api/auth/logout').flush(null, { status: 204, statusText: 'No Content' });
    await out;

    expect(session().user()).toBeNull();
    expect(clear).toHaveBeenCalled();
    expect(ended).toHaveBeenCalledOnce();
    // Back to the device's language (English here), the appearance stays (ADR 0003).
    expect(TestBed.inject(LanguageService).lang()).toBe('en');
    expect(TestBed.inject(ThemeService).appearance().accent).toBe('violet');

    // The next request asks for the token of the new pre-session.
    const post = firstValueFrom(TestBed.inject(HttpClient).post('/api/auth/login', {}));
    await answerCsrf('pre-session');
    http().expectOne('/api/auth/login').flush({ status: 'signedIn' });
    await post;
  });

  it('counts a sign-out whose session had already expired as done', async () => {
    await startSession({}, me());
    const out = session().signOut();
    await answerCsrf();
    failWith('/api/auth/logout', 401, ErrorCode.UNAUTHENTICATED);
    await out;
    expect(session().user()).toBeNull();
  });

  it('keeps the user signed in when the sign-out fails on the server', async () => {
    await startSession({}, me());
    const out = session().signOut();
    await answerCsrf();
    failWith('/api/auth/logout', 500, ErrorCode.INTERNAL_ERROR);
    await expect(out).rejects.toMatchObject({ status: 500 });
    expect(session().user()).not.toBeNull();
  });
});
