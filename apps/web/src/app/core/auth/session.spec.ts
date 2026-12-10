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
    login.flush(null, { status: 204, statusText: 'No Content' });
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
    request.flush(null, { status: 204, statusText: 'No Content' });
    await answerCsrf('admin');
    http()
      .expectOne('/api/auth/me')
      .flush(me({ isInstanceAdmin: true }));
    await done;
    expect(session().config()?.setupRequired).toBe(false);
    expect(session().user()?.isInstanceAdmin).toBe(true);
  });
});
