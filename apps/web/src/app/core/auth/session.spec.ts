import { TestBed } from '@angular/core/testing';
import {
  MemoryStorage,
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
});
