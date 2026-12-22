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

  it('names the three benefits with a line each; the logo beside the name is decorative', async () => {
    const { root, refresh } = await openPage('/welcome');
    const benefits = () =>
      [...root.querySelectorAll('.ft-benefits > li')].map((benefit) =>
        [...benefit.querySelectorAll('p')].map(textOf),
      );
    expect(benefits()).toEqual([
      ['Savings goals with progress', 'You always see what is missing and by when.'],
      ['Savings rates that book themselves', 'Set up once, paid in on time.'],
      ['Tax exemption at a glance', 'So no interest is taxed unnecessarily.'],
    ]);
    expect(root.querySelector('ft-app-mark > span')?.getAttribute('aria-hidden')).toBe('true');
    TestBed.inject(LanguageService).use('de');
    await refresh();
    expect(textOf(root)).toContain('Spar gezielt auf das, was dir wichtig ist');
    expect(benefits()[1]?.[1]).toBe('Einmal einrichten, pünktlich eingezahlt.');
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
    const signIn = button(root, 'Sign in');
    expect(signIn?.classList).toContain('pn-btn-filled');
    expect(textOf(signIn?.nextElementSibling)).toBe(en);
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
