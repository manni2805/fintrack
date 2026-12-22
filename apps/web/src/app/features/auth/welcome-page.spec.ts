import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import {
  LEVEL_1,
  button,
  click,
  http,
  openPage,
  provideTestApp,
  textOf,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { LanguageService } from '../../i18n/language.service';

describe('A01 welcome', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp({ routes }) }));
  afterEach(() => http().verify());

  it('offers sign-up and sign-in in registration mode open, with one h1', async () => {
    const { root } = await openPage('/welcome', { registrationMode: 'open' });
    expect(root.querySelectorAll(LEVEL_1)).toHaveLength(1);
    expect(textOf(root.querySelector('h1'))).toBe('FinTrack');
    expect(button(root, 'Create account')?.classList).toContain('pn-btn-filled');
    expect(button(root, 'Sign in')?.classList).toContain('pn-btn-tinted');
    expect(root.querySelector('ft-language-switch')).not.toBeNull();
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
  ] as const)('in mode %s says so and offers only sign-in', async (registrationMode, en, de) => {
    const { root, refresh } = await openPage('/welcome', { registrationMode });
    expect(button(root, 'Create account')).toBeUndefined();
    expect(textOf(root)).toContain(en);
    expect(textOf(root)).not.toContain('household invitation');
    expect(button(root, 'Sign in')?.classList).toContain('pn-btn-filled');
    TestBed.inject(LanguageService).use('de');
    await refresh();
    expect(textOf(root)).toContain(de);
  });

  it('opens sign-in', async () => {
    const { root, refresh } = await openPage('/welcome');
    click(root, 'Sign in');
    await refresh();
    expect(TestBed.inject(Router).url).toBe('/login');
  });
});
