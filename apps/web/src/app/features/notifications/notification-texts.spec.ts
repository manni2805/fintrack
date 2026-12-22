import { TestBed } from '@angular/core/testing';
import type { NotificationInfo, NotificationKind } from '@fintrack/shared';
import { TranslocoTestingModule } from '@jsverse/transloco';
import de from '../../../../public/i18n/de.json';
import en from '../../../../public/i18n/en.json';
import { notificationInfo } from '../../../testing/notifications';
import { CLOCK } from '../../core/clock';
import { provideIcuTranspiler } from '../../i18n/icu-transpiler';
import { type AppLang, LanguageService } from '../../i18n/language.service';
import { translocoConfig } from '../../i18n/transloco-config';
import { NotificationTexts } from './notification-texts';

/** No-break space, as `Intl` writes it between amount and currency. */
const NBSP = '\u00a0';

describe('NotificationTexts', () => {
  const setup = (lang: AppLang) => {
    TestBed.configureTestingModule({
      imports: [
        TranslocoTestingModule.forRoot({ langs: { de, en }, translocoConfig, preloadLangs: true }),
      ],
      providers: [
        provideIcuTranspiler(),
        { provide: CLOCK, useValue: () => new Date(2026, 11, 18) },
      ],
    });
    TestBed.inject(LanguageService).use(lang);
    return TestBed.inject(NotificationTexts);
  };
  afterEach(() => document.documentElement.setAttribute('lang', 'en'));

  const of = (kind: string, params: NotificationInfo['params']): NotificationInfo =>
    notificationInfo({ kind: kind as NotificationKind, params });

  it.each<[AppLang, string, NotificationInfo['params'], string, string]>([
    [
      'en',
      'admin',
      { event: 'passwordLinkCreated' },
      'Password link created',
      'The administrator created a link to reset your password.',
    ],
    [
      'de',
      'admin',
      { event: 'secondFactorReset' },
      'Zweiter Faktor zurückgesetzt',
      'Der Administrator hat deine Zwei-Faktor-Anmeldung zurückgesetzt. Richte sie in deinem Profil neu ein.',
    ],
    [
      'de',
      'admin',
      { event: 'roleReceived' },
      'Du bist jetzt Administrator',
      'Die Administration steht jetzt in deinem Menü.',
    ],
    [
      'en',
      'admin',
      { event: 'roleReceived' },
      'You are now the administrator',
      'The administration is now in your menu.',
    ],
    [
      'de',
      'admin',
      { event: 'roleLost' },
      'Administrator gewechselt',
      'Du bist nicht mehr Administrator dieses FinTrack.',
    ],
    [
      'en',
      'admin',
      { event: 'roleLost' },
      'Administrator changed',
      'You are no longer the administrator of this FinTrack.',
    ],
    [
      'en',
      'admin',
      { event: 'somethingNew' as never },
      'Notification',
      'There is something new in your household.',
    ],
    [
      'en',
      'rateReminder',
      { goalName: 'Urlaub', amountCents: 25_000, date: '2026-12-19' },
      'Upcoming savings rate',
      'On 19 December, €250.00 will be paid into “Urlaub”.',
    ],
    [
      'de',
      'rateReminder',
      { goalName: 'Urlaub', amountCents: 25_000, date: '2026-12-19' },
      'Sparrate steht an',
      `Am 19. Dezember werden 250,00${NBSP}€ in „Urlaub“ eingezahlt.`,
    ],
    [
      'en',
      'rateExecuted',
      { goalName: 'Urlaub', amountCents: 5_000, date: '2026-12-18' },
      'Savings rate paid in',
      'On 18 December, €50.00 was paid into “Urlaub”.',
    ],
    [
      'de',
      'rateExecuted',
      { goalName: 'Urlaub', amountCents: 5_000, date: '2026-12-18' },
      'Sparrate eingezahlt',
      `Am 18. Dezember wurden 50,00${NBSP}€ in „Urlaub“ eingezahlt.`,
    ],
    [
      'en',
      'rateExecuted',
      { goalName: 'Urlaub', amountCents: 5_000, date: '2026-12-18', count: 3, totalCents: 15_000 },
      'Savings rate paid in',
      '3 deposits into “Urlaub”, €150.00 in total, the last on 18 December.',
    ],
    [
      'de',
      'rateExecuted',
      { goalName: 'Urlaub', amountCents: 5_000, date: '2026-12-18', count: 3, totalCents: 15_000 },
      'Sparrate eingezahlt',
      `3 Einzahlungen in „Urlaub“, zusammen 150,00${NBSP}€, die letzte am 18. Dezember.`,
    ],
    [
      'en',
      'goalDue',
      { goalName: 'Auto', date: '2027-01-05', missingCents: 12_345 },
      'Savings goal due soon',
      '“Auto” is due on 5 January 2027. €123.45 still missing.',
    ],
    [
      'de',
      'goalDue',
      { goalName: 'Auto', date: '2027-01-05', missingCents: 12_345 },
      'Sparziel bald fällig',
      `„Auto“ ist am 5. Januar 2027 fällig. Es fehlen noch 123,45${NBSP}€.`,
    ],
    [
      'en',
      'goalReached',
      { goalName: 'Auto', amountCents: 1_000_000 },
      'Goal reached',
      '“Auto” is fully saved: €10,000.00.',
    ],
    [
      'de',
      'goalReached',
      { goalName: 'Auto', amountCents: 1_000_000 },
      'Ziel erreicht',
      `„Auto“ ist vollständig angespart: 10.000,00${NBSP}€.`,
    ],
    [
      'en',
      'accountAttention',
      { accountName: 'Tagesgeld', date: '2026-11-18' },
      'Check balance',
      'The balance of “Tagesgeld” hasn’t been updated since 18 November. Enter the current balance.',
    ],
    [
      'de',
      'accountAttention',
      { accountName: 'Tagesgeld', date: '2026-11-18' },
      'Kontostand prüfen',
      'Der Kontostand von „Tagesgeld“ ist seit dem 18. November unverändert. Trag den aktuellen Stand ein.',
    ],
    [
      'en',
      'exemption80',
      { taxYear: 2026, bankKey: 'ing', personNames: ['Alex', 'Sam'], percent: 80 },
      'Tax exemption 80% used',
      'Alex and Sam: 80% of the 2026 exemption order at ING is used.',
    ],
    [
      'de',
      'exemption80',
      { taxYear: 2026, bankName: 'Sparda', personNames: ['Alex'], percent: 99 },
      'Freistellung ab 80 % genutzt',
      `Alex: 99${NBSP}% des Freistellungsauftrags 2026 bei Sparda sind genutzt.`,
    ],
  ])('renders %s %s', (lang, kind, params, title, body) => {
    expect(setup(lang).text(of(kind, params))).toEqual({ title, body });
  });

  it('shows a kind it does not know with a neutral text', () => {
    expect(setup('en').text(of('exemption90', {}))).toEqual({
      title: 'Notification',
      body: 'There is something new in your household.',
    });
    TestBed.resetTestingModule();
    expect(setup('de').text(of('exemption90', {}))).toEqual({
      title: 'Mitteilung',
      body: 'In deinem Haushalt gibt es etwas Neues.',
    });
  });

  it('shows a notification without the values its text needs with the neutral text', () => {
    const texts = setup('en');
    const neutral = texts.text(of('unknownKind', {}));
    expect(texts.text(of('rateReminder', { goalName: 'Urlaub', date: '2026-12-19' }))).toEqual(
      neutral,
    );
    expect(texts.text(of('accountAttention', { accountName: 'Giro', date: 'yesterday' }))).toEqual(
      neutral,
    );
    const order = { taxYear: 2026, personNames: ['Alex'], percent: 80 };
    expect(texts.text(of('exemption80', { ...order, bankKey: 'gone' as never }))).toEqual(neutral);
    expect(texts.text(of('exemption80', { ...order, bankKey: 'ing', personNames: [] }))).toEqual(
      neutral,
    );
  });

  it('follows a switch of the language', () => {
    const texts = setup('en');
    const reached = of('goalReached', { goalName: 'Auto', amountCents: 100 });
    expect(texts.text(reached).title).toBe('Goal reached');
    TestBed.inject(LanguageService).use('de');
    expect(texts.text(reached).title).toBe('Ziel erreicht');
  });

  describe('household activity', () => {
    const MEMBER = '0193c000-0000-7000-8000-0000000000c1';
    const READER = '0193c000-0000-7000-8000-0000000000c2';
    const activity = (params: NotificationInfo['params'], memberId: string | null = MEMBER) =>
      notificationInfo({
        kind: 'householdActivity',
        params,
        target: memberId ? { memberId } : {},
      });

    it.each<[AppLang, NotificationInfo['params'], string]>([
      ['de', { change: 'joined', memberName: 'Mia' }, 'Mia ist dem Haushalt beigetreten.'],
      ['en', { change: 'joined', memberName: 'Mia' }, 'Mia joined the household.'],
      ['de', { change: 'left', memberName: 'Mia' }, 'Mia hat den Haushalt verlassen.'],
      ['en', { change: 'left', memberName: 'Mia' }, 'Mia left the household.'],
      ['de', { change: 'removed', memberName: 'Mia' }, 'Mia wurde aus dem Haushalt entfernt.'],
      ['en', { change: 'removed', memberName: 'Mia' }, 'Mia was removed from the household.'],
      ['de', { change: 'role', memberName: 'Mia', role: 'admin' }, 'Mia ist jetzt Verwalter.'],
      ['en', { change: 'role', memberName: 'Mia', role: 'member' }, 'Mia’s role is now Member.'],
      ['de', { change: 'canEdit', memberName: 'Mia', canEdit: true }, 'Mia darf jetzt bearbeiten.'],
      ['en', { change: 'canEdit', memberName: 'Mia', canEdit: false }, 'Mia may no longer edit.'],
    ])('tells in %s what changed: %j', (lang, params, body) => {
      const texts = setup(lang);
      expect(texts.text(activity(params), READER)).toEqual({
        title: lang === 'de' ? 'Aktivität im Haushalt' : 'Household activity',
        body,
      });
    });

    it('speaks to the reader when the change is about them', () => {
      const de = setup('de');
      const own = (params: NotificationInfo['params']) => de.text(activity(params, READER), READER);
      expect(own({ change: 'role', memberName: 'Mia', role: 'admin' }).body).toBe(
        'Du bist jetzt Verwalter.',
      );
      expect(own({ change: 'canEdit', memberName: 'Mia', canEdit: false }).body).toBe(
        'Du darfst nicht mehr bearbeiten.',
      );
      TestBed.resetTestingModule();
      const en = setup('en');
      expect(
        en.text(activity({ change: 'canEdit', memberName: 'Mia', canEdit: true }, READER), READER)
          .body,
      ).toBe('You may now edit.');
      expect(
        en.text(activity({ change: 'role', memberName: 'Mia', role: 'member' }, READER), READER)
          .body,
      ).toBe('Your role is now Member.');
    });

    it('names no one when the member deleted the account', () => {
      expect(setup('de').text(activity({ change: 'left' }, null)).body).toBe(
        'Eine gelöschte Person hat den Haushalt verlassen.',
      );
      TestBed.resetTestingModule();
      const en = setup('en');
      expect(en.text(activity({ change: 'left' }, null)).body).toBe(
        'A deleted person left the household.',
      );
      expect(en.text(activity({ change: 'joined' }, null)).body).toBe(
        'A deleted person joined the household.',
      );
    });

    it('shows an unknown change or a change without its value with the neutral text', () => {
      const texts = setup('en');
      const neutral = texts.text(of('unknownKind', {}));
      const broken: NotificationInfo['params'][] = [
        { memberName: 'Mia' },
        { change: 'promoted' as never, memberName: 'Mia' },
        { change: 'role', memberName: 'Mia' },
        { change: 'role', memberName: 'Mia', role: 'owner' as never },
        { change: 'canEdit', memberName: 'Mia' },
        { change: 'joined', memberName: 42 as never },
      ];
      for (const params of broken) expect(texts.text(activity(params), READER)).toEqual(neutral);
    });
  });
});
