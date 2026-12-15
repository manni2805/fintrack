import { TestBed } from '@angular/core/testing';
import { TranslocoService, TranslocoTestingModule } from '@jsverse/transloco';
import de from '../../../public/i18n/de.json';
import en from '../../../public/i18n/en.json';
import { IcuTranspiler, provideIcuTranspiler } from './icu-transpiler';
import { LanguageService } from './language.service';
import { translocoConfig } from './transloco-config';

describe('IcuTranspiler', () => {
  const setup = () => {
    TestBed.configureTestingModule({
      imports: [
        TranslocoTestingModule.forRoot({ langs: { de, en }, translocoConfig, preloadLangs: true }),
      ],
      providers: [provideIcuTranspiler()],
    });
    return {
      transloco: TestBed.inject(TranslocoService),
      language: TestBed.inject(LanguageService),
    };
  };

  afterEach(() => {
    vi.unstubAllGlobals();
    document.documentElement.setAttribute('lang', 'en');
  });

  it.each<['de' | 'en', number, string]>([
    ['de', 1, 'noch 1 Tag'],
    ['de', 15, 'noch 15 Tage'],
    ['de', 1234, 'noch 1.234 Tage'],
    ['en', 1, '1 day left'],
    ['en', 15, '15 days left'],
    ['en', 1234, '1,234 days left'],
  ])('%s: plural with n = %i → %j', (lang, n, text) => {
    const { transloco, language } = setup();
    language.use(lang);
    expect(transloco.translate('date.daysLeft', { n })).toBe(text);
  });

  it('fills in simple placeholders', () => {
    const { transloco, language } = setup();
    language.use('en');
    expect(transloco.translate('goal.amountOfTarget', { saved: '€1', target: '€2' })).toBe(
      '€1 of €2',
    );
  });

  it.each<['de' | 'en', string]>([
    ['de', 'Höchstens 1.234,50\u00a0€ – so viel ist angespart.'],
    ['en', 'At most €1,234.50 – that’s how much is saved.'],
  ])('%s: shows an amount in cents as money (ADR 0017)', (lang, text) => {
    const { transloco, language } = setup();
    language.use(lang);
    const key = 'errors.field.WITHDRAWAL_EXCEEDS_SAVED';
    expect(transloco.translate(key, { maxCents: 123_450 })).toBe(text);
  });

  it('returns texts without placeholders unchanged', () => {
    const { transloco, language } = setup();
    language.use('de');
    expect(transloco.translate('common.save')).toBe('Speichern');
  });

  it('keeps tags as text instead of interpreting them', () => {
    const transpiler = new IcuTranspiler();
    expect(
      transpiler.transpile({ value: '<b>{n}</b>', params: { n: 1 }, translation: {}, key: 'k' }),
    ).toBe('<b>1</b>');
  });

  it('returns the message as it is when a parameter is missing, instead of throwing', () => {
    const { transloco, language } = setup();
    language.use('en');
    expect(transloco.translate('auth.invitation.joined')).toBe('You joined “{name}”');
  });

  it('passes values that are not strings through', () => {
    const transpiler = new IcuTranspiler();
    const value = { a: 1 };
    expect(transpiler.transpile({ value, translation: {}, key: 'k' })).toBe(value);
  });

  it('needs neither eval nor the Function constructor (CSP without unsafe-eval)', () => {
    const forbidden = () => {
      throw new EvalError('code generation from strings is blocked');
    };
    vi.stubGlobal('Function', forbidden);
    vi.stubGlobal('eval', forbidden);
    const transpiler = new IcuTranspiler();
    transpiler.onLangChanged('de');
    const message = '{n, plural, one {seit # Tag fällig} other {seit # Tagen fällig}} um {time}';
    expect(
      transpiler.transpile({
        value: message,
        params: { n: 3, time: '00:59' },
        translation: {},
        key: 'k',
      }),
    ).toBe('seit 3 Tagen fällig um 00:59');
  });
});
