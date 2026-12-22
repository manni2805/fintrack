import { TestBed } from '@angular/core/testing';
import type { RegistrationMode } from '@fintrack/shared';
import { TranslocoService } from '@jsverse/transloco';
import { adminOverview } from '../../../testing/admin';
import { provideTestApp } from '../../../testing/test-app';
import { type AppLang, LanguageService } from '../../i18n/language.service';
import { signUpText } from './sign-up-text';

describe('signUpText', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp() }));

  it.each<[AppLang, RegistrationMode, number, string]>([
    ['en', 'open', 0, 'Open'],
    ['en', 'open', 2, 'Open'],
    ['en', 'invite', 0, 'Invite only'],
    ['en', 'invite', 1, 'Invite only · 1 open invitation'],
    ['en', 'invite', 2, 'Invite only · 2 open invitations'],
    ['en', 'closed', 2, 'Closed'],
    ['de', 'open', 0, 'Offen'],
    ['de', 'invite', 1, 'Nur mit Einladung · 1 offene Einladung'],
    ['de', 'invite', 2, 'Nur mit Einladung · 2 offene Einladungen'],
    ['de', 'closed', 1, 'Geschlossen'],
  ])('says in %s who can sign up: %s, %i open', (language, registrationMode, open, text) => {
    TestBed.inject(LanguageService).use(language);
    const transloco = TestBed.inject(TranslocoService);
    const t = (key: string, params = {}) => transloco.translate<string>(key, params);
    expect(signUpText(adminOverview({ registrationMode, openInvitations: open }), t)).toBe(text);
  });
});
