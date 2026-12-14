import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ErrorCode } from '@fintrack/shared';
import { firstValueFrom } from 'rxjs';
import {
  MemoryStorage,
  answerCsrf,
  failWith,
  http,
  me,
  provideTestApp,
  settle,
  startSession,
} from '../../../testing/test-app';
import { LANGUAGE_STORAGE_KEY, LanguageService } from '../../i18n/language.service';
import { ApiError } from '../api/api-error';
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

  it('is not signed in while a second factor is missing, and asks for a new CSRF token', async () => {
    await startSession({}, null);
    const signedIn = session().signIn('user@example.com', 'correct horse battery');
    await answerCsrf('pre-session');
    http().expectOne('/api/auth/login').flush({ status: 'mfaRequired' });
    await expect(signedIn).rejects.toBeInstanceOf(ApiError);
    expect(session().user()).toBeNull();

    const again = session().signIn('user@example.com', 'correct horse battery');
    await answerCsrf('pending');
    const login = http().expectOne('/api/auth/login');
    expect(login.request.headers.get('X-CSRF-Token')).toBe('pending');
    login.flush({ status: 'mfaRequired' });
    await expect(again).rejects.toBeInstanceOf(ApiError);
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
    expect(clear).toHaveBeenCalledOnce();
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
