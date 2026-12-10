import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import * as shared from '@fintrack/shared';
import { TranslocoTestingModule } from '@jsverse/transloco';
import de from '../../../../public/i18n/de.json';
import en from '../../../../public/i18n/en.json';
import { provideIcuTranspiler } from '../../i18n/icu-transpiler';
import { type AppLang, LanguageService } from '../../i18n/language.service';
import { translocoConfig } from '../../i18n/transloco-config';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  checkPassword,
  passwordLength,
} from './password-policy';
import { PasswordRules } from './password-rules';

describe('password policy (ADR 0012)', () => {
  it('allows 12 to 128 characters', () => {
    expect(PASSWORD_MIN_LENGTH).toBe(12);
    expect(PASSWORD_MAX_LENGTH).toBe(128);
  });

  it('uses the limits of packages/shared, which the API enforces', () => {
    expect(PASSWORD_MIN_LENGTH).toBe(shared.PASSWORD_MIN_LENGTH);
    expect(PASSWORD_MAX_LENGTH).toBe(shared.PASSWORD_MAX_LENGTH);
  });

  it('counts the NFC form like the API: e plus a combining accent is one character', () => {
    expect(passwordLength('e\u0301'.repeat(12))).toBe(12);
    expect(checkPassword('e\u0301'.repeat(6), false).length).toBe(false);
  });

  it('counts characters (code points), not UTF-16 units', () => {
    expect(passwordLength('abc')).toBe(3);
    expect(passwordLength('🔑🔑')).toBe(2);
    expect(passwordLength('Grüße')).toBe(5);
  });

  it.each([
    ['', null, false, false],
    ['a'.repeat(11), false, false, true],
    ['a'.repeat(12), false, true, true],
    ['a'.repeat(128), false, true, true],
    ['a'.repeat(129), false, false, true],
    ['🔑'.repeat(12), false, true, true],
    ['🔑'.repeat(6), false, false, true],
    ['a'.repeat(12), true, true, false],
    ['a'.repeat(12), null, true, false],
  ])('%j (common: %s) → length %s, not common %s', (password, common, length, notCommon) => {
    const result = checkPassword(password, common);
    expect(result.length).toBe(length);
    expect(result.notCommon).toBe(notCommon);
    expect(result.ok).toBe(length && notCommon);
  });

  it('has no composition rules: any characters count', () => {
    expect(checkPassword('            ', false).ok).toBe(true);
    expect(checkPassword('lowercaseonly', false).ok).toBe(true);
  });
});

@Component({
  imports: [PasswordRules],
  template: `<input type="password" aria-label="Password" aria-describedby="pw-rules" />
    <ft-password-rules id="pw-rules" [password]="password()" [common]="common()" />`,
})
class Host {
  readonly password = signal('');
  readonly common = signal<boolean | null>(null);
}

describe('PasswordRules', () => {
  const render = async (lang: AppLang, change: (host: Host) => void = () => undefined) => {
    TestBed.configureTestingModule({
      imports: [
        Host,
        TranslocoTestingModule.forRoot({ langs: { de, en }, translocoConfig, preloadLangs: true }),
      ],
      providers: [provideIcuTranspiler()],
    });
    const language = TestBed.inject(LanguageService);
    language.use(lang);
    const fixture = TestBed.createComponent(Host);
    change(fixture.componentInstance);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const items = () => [...element.querySelectorAll('li')];
    const states = () =>
      items().map((item) => ({
        met: item.classList.contains('ft-rule-met'),
        icon: item.querySelector('svg path')?.getAttribute('d'),
      }));
    return { fixture, host: fixture.componentInstance, element, language, items, states };
  };

  /** Pane's `check` and `minus` icons. */
  const CHECK = 'M5 12.5l4.5 4.5L19 7.5';
  const MINUS = 'M5 12h14';

  afterEach(() => document.documentElement.setAttribute('lang', 'en'));

  it.each<[AppLang, string[]]>([
    ['en', ['12 to 128 characters', 'Not a common password']],
    ['de', ['12 bis 128 Zeichen', 'Kein häufiges Passwort']],
  ])('%s: lists the two rules, no composition rules', async (lang, rules) => {
    const { items } = await render(lang);
    expect(items()).toHaveLength(2);
    expect(items().map((item) => item.querySelector('.ft-rule-text')?.textContent?.trim())).toEqual(
      rules,
    );
  });

  it('shows open rules with a dash, not by colour alone', async () => {
    const { states } = await render('en');
    expect(states()).toEqual([
      { met: false, icon: MINUS },
      { met: false, icon: MINUS },
    ]);
  });

  it('ticks a rule with the check icon once it is met', async () => {
    const { states, host, fixture } = await render('en');
    host.password.set('correct horse battery');
    await fixture.whenStable();
    expect(states()[0]).toEqual({ met: true, icon: CHECK });
    expect(states()[1]).toEqual({ met: false, icon: MINUS });
    host.common.set(false);
    await fixture.whenStable();
    expect(states()[1]).toEqual({ met: true, icon: CHECK });
  });

  it('opens the rule again for a common password', async () => {
    const { states } = await render('en', (host) => {
      host.password.set('password1234');
      host.common.set(true);
    });
    expect(states()).toEqual([
      { met: true, icon: CHECK },
      { met: false, icon: MINUS },
    ]);
  });

  it('keeps the icons away from screen readers', async () => {
    const { element } = await render('en');
    for (const icon of element.querySelectorAll('svg')) {
      expect(icon.getAttribute('aria-hidden')).toBe('true');
    }
  });

  it.each<[AppLang, string]>([
    ['en', '12 to 128 characters (met). Not a common password (not met).'],
    ['de', '12 bis 128 Zeichen (erfüllt). Kein häufiges Passwort (nicht erfüllt).'],
  ])('%s: describes the field with every rule and its state', async (lang, description) => {
    const { element } = await render(lang, (host) => host.password.set('a'.repeat(12)));
    const input = element.querySelector('input')!;
    const target = element.querySelector(`#${input.getAttribute('aria-describedby')}`);
    expect(target?.tagName).toBe('FT-PASSWORD-RULES');
    expect(target?.textContent?.replace(/\s+/g, ' ').trim()).toBe(description);
  });

  it('follows a language switch', async () => {
    const { items, language, fixture } = await render('en');
    language.use('de');
    await fixture.whenStable();
    expect(items()[0]!.querySelector('.ft-rule-text')?.textContent?.trim()).toBe(
      '12 bis 128 Zeichen',
    );
  });
});
