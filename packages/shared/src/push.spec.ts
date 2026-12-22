import { describe, expect, it } from 'vitest';
import type { Language } from './auth.js';
import {
  ADMIN_NOTIFICATION_EVENTS,
  LOCK_SCREEN_MODES,
  type LockScreenMode,
  NOTIFICATION_KINDS,
  type NotificationKind,
  type NotificationParams,
} from './notifications.js';
import { PUSH_TEXTS, renderPush, renderPushSummary, renderPushTest } from './push.js';

const LANGUAGES: readonly Language[] = ['de', 'en'];
const today = '2026-12-22';

interface Sample {
  kind: NotificationKind;
  params: NotificationParams;
  self?: boolean;
}

const reminder: Sample = {
  kind: 'rateReminder',
  params: { goalName: 'Urlaub', amountCents: 77_777, date: '2026-12-23' },
};
const catchUp: Sample = {
  kind: 'rateExecuted',
  params: {
    goalName: 'Urlaub',
    amountCents: 77_777,
    date: '2026-12-22',
    count: 3,
    totalCents: 233_331,
  },
};
const due: Sample = {
  kind: 'goalDue',
  params: { goalName: 'Urlaub', date: '2027-01-02', missingCents: 77_777 },
};

/** Every kind in every form it has, with names and amounts that a test can look for. */
const SAMPLES: readonly Sample[] = [
  reminder,
  {
    kind: 'rateExecuted',
    params: { goalName: 'Urlaub', amountCents: 77_777, date: '2026-12-22' },
  },
  catchUp,
  due,
  { kind: 'goalReached', params: { goalName: 'Urlaub', amountCents: 77_777 } },
  { kind: 'accountAttention', params: { accountName: 'Tagesgeld', date: '2026-11-20' } },
  {
    kind: 'exemption80',
    params: { taxYear: 2026, bankName: 'Hausbank', personNames: ['Erika', 'Max'], percent: 82 },
  },
  { kind: 'householdActivity', params: { change: 'joined', memberName: 'Erika' } },
  { kind: 'householdActivity', params: { change: 'left' } },
  { kind: 'householdActivity', params: { change: 'removed', memberName: 'Erika' } },
  { kind: 'householdActivity', params: { change: 'role', memberName: 'Erika', role: 'admin' } },
  {
    kind: 'householdActivity',
    params: { change: 'canEdit', memberName: 'Erika', canEdit: false },
    self: true,
  },
  ...ADMIN_NOTIFICATION_EVENTS.map((event): Sample => ({ kind: 'admin', params: { event } })),
];

const render = ({ kind, params, self }: Sample, language: Language, lockScreen: LockScreenMode) =>
  renderPush({ kind, params, aboutReader: self === true }, { language, lockScreen, today });

/** Amounts, their currency and shares of an amount. */
const AMOUNT = /€|EUR|%|777|333|\b82\b|\b80\b/;
const NAMES = /Urlaub|Tagesgeld|Hausbank|Erika|Max/;

describe('renderPush', () => {
  it('has a sample of every kind', () => {
    expect(new Set(SAMPLES.map(({ kind }) => kind))).toEqual(new Set(NOTIFICATION_KINDS));
  });

  for (const language of LANGUAGES) {
    it(`fills every placeholder and never needs the neutral text (${language})`, () => {
      for (const sample of SAMPLES) {
        for (const lockScreen of LOCK_SCREEN_MODES) {
          const { title, body } = render(sample, language, lockScreen);
          expect(`${title} ${body}`).not.toMatch(/[{}]|undefined|NaN/);
          expect(title).not.toBe(PUSH_TEXTS[language].unknown.title);
        }
      }
    });

    it(`has no amount in any kind without amounts (${language})`, () => {
      for (const sample of SAMPLES) {
        const { title, body } = render(sample, language, 'noAmounts');
        expect(`${title} ${body}`).not.toMatch(AMOUNT);
      }
    });

    it(`has neither names nor amounts in the minimal text, one for all kinds (${language})`, () => {
      const texts = new Set(
        SAMPLES.map((sample) => JSON.stringify(render(sample, language, 'minimal'))),
      );
      expect(texts.size).toBe(1);
      const [text] = texts;
      expect(text).not.toMatch(AMOUNT);
      expect(text).not.toMatch(NAMES);
      expect(text).toBe(JSON.stringify(PUSH_TEXTS[language].minimal));
    });
  }

  it('shows names and amounts in full', () => {
    expect(render(reminder, 'de', 'full').body).toBe(
      'Am 23. Dezember werden 777,77\u00a0€ in „Urlaub“ eingezahlt.',
    );
    expect(render(catchUp, 'en', 'full').body).toBe(
      '3 deposits into “Urlaub”, €2,333.31 in total, the last on 22 December.',
    );
    expect(render(due, 'en', 'full').body).toBe(
      '“Urlaub” is due on 2 January 2027. €777.77 still missing.',
    );
  });

  it('keeps the names without amounts', () => {
    expect(render(reminder, 'de', 'noAmounts').body).toBe(
      'Am 23. Dezember steht die Einzahlung in „Urlaub“ an.',
    );
  });

  it('speaks to the reader about themselves', () => {
    const role: Sample = {
      kind: 'householdActivity',
      params: { change: 'role', memberName: 'Erika', role: 'admin' },
    };
    expect(render({ ...role, self: true }, 'de', 'full').body).toBe('Du bist jetzt Verwalter.');
    expect(render(role, 'de', 'full').body).toBe('Erika ist jetzt Verwalter.');
  });

  it('never fills a placeholder that a name contains, and keeps names on one line', () => {
    const sample: Sample = {
      kind: 'goalReached',
      params: { goalName: '{amount}\nX', amountCents: 100 },
    };
    expect(render(sample, 'en', 'full').body).toBe('“{amount} X” is fully saved: €1.00.');
  });

  it('has a neutral text for a notification without its values', () => {
    expect(render({ kind: 'goalReached', params: {} }, 'en', 'full')).toEqual(
      PUSH_TEXTS.en.unknown,
    );
  });
});

describe('the other texts', () => {
  it('counts several notifications, but not in the minimal text', () => {
    expect(renderPushSummary(5, { language: 'de', lockScreen: 'noAmounts' }).title).toBe(
      '5 neue Mitteilungen',
    );
    expect(renderPushSummary(5, { language: 'de', lockScreen: 'minimal' })).toEqual(
      PUSH_TEXTS.de.minimal,
    );
  });

  it('has a test text in both languages', () => {
    expect(renderPushTest('de').title).toBe('Test-Mitteilung');
    expect(renderPushTest('en').title).toBe('Test notification');
  });
});
