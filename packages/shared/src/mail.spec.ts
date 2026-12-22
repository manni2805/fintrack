import { describe, expect, it } from 'vitest';
import {
  LANGUAGES,
  MAIL_TEXTS,
  mailSafeText,
  renderAdminNoticeMail,
  renderHouseholdInvitationMail,
  renderPasswordResetMail,
  renderTestMail,
} from './index.js';

const RESET_LINK = 'https://fintrack.test/reset-password#token=' + 'A'.repeat(43);
const INVITATION_LINK = 'https://fintrack.test/invitation#token=' + 'B'.repeat(43);

describe('mail texts (ADR 0001)', () => {
  it('exist in German and English with the same placeholders', () => {
    const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const kind of ['passwordReset', 'householdInvitation'] as const) {
      expect(placeholders(MAIL_TEXTS.de[kind].body)).toEqual(
        placeholders(MAIL_TEXTS.en[kind].body),
      );
    }
    expect(Object.keys(MAIL_TEXTS).sort()).toEqual([...LANGUAGES].sort());
  });

  it('have fixed single-line subjects without placeholders', () => {
    for (const language of LANGUAGES) {
      for (const kind of ['passwordReset', 'householdInvitation'] as const) {
        const { subject } = MAIL_TEXTS[language][kind];
        expect(subject).not.toMatch(/[\r\n{}]/);
      }
    }
  });
});

describe('renderAdminNoticeMail (ADR 0030)', () => {
  const at = new Date('2026-12-22T09:05:00.000Z');

  it.each([
    [
      'de',
      'passwordLinkCreated',
      'FinTrack: Ein Link zum Zurücksetzen deines Passworts wurde erstellt',
      /^am 22\. Dezember 2026 um 10:05 MEZ hat der Administrator/m,
      'Wenn du nicht darum gebeten hast, sprich mit der Person, die dieses FinTrack betreibt.',
    ],
    [
      'de',
      'secondFactorReset',
      'FinTrack: Deine Zwei-Faktor-Anmeldung wurde zurückgesetzt',
      /^am 22\. Dezember 2026 um 10:05 MEZ hat der Administrator/m,
      'Wenn du nicht darum gebeten hast, sprich mit der Person, die dieses FinTrack betreibt.',
    ],
    [
      'en',
      'passwordLinkCreated',
      'FinTrack: a link to reset your password was created',
      /^On 22 December 2026(,| at) 10:05 CET the administrator/m,
      'If you did not ask for this, talk to the person who runs this FinTrack.',
    ],
    [
      'en',
      'secondFactorReset',
      'FinTrack: your two-factor sign-in was reset',
      /^On 22 December 2026(,| at) 10:05 CET the administrator/m,
      'If you did not ask for this, talk to the person who runs this FinTrack.',
    ],
  ] as const)('says in %s what happened and when: %s', (language, event, subject, when, advice) => {
    const mail = renderAdminNoticeMail(language, { event, at });
    expect(mail.subject).toBe(subject);
    expect(mail.body).toMatch(when);
    expect(mail.body).toContain(advice);
    expect(mail.body).not.toMatch(/https?:|\{\w+\}/);
  });

  it('has both languages for what opens the way into an account, and for nothing else', () => {
    for (const language of LANGUAGES) {
      expect(Object.keys(MAIL_TEXTS[language].adminNotice)).toEqual([
        'passwordLinkCreated',
        'secondFactorReset',
      ]);
    }
  });
});

describe('renderTestMail (S34)', () => {
  it.each([
    [
      'de',
      'Test-Mail von FinTrack',
      'Der Mailversand funktioniert. Diese Nachricht hast du in der Administration angefordert.',
    ],
    [
      'en',
      'Test mail from FinTrack',
      'Sending mail works. You asked for this message in the administration.',
    ],
  ] as const)('is a fixed text in %s', (language, subject, body) => {
    expect(renderTestMail(language)).toEqual({ subject, body });
  });
});

describe('renderPasswordResetMail', () => {
  it('writes the link and its lifetime in German', () => {
    const mail = renderPasswordResetMail('de', { link: RESET_LINK, minutes: 30 });
    expect(mail.subject).toBe('FinTrack: Passwort zurücksetzen');
    expect(mail.body).toContain(`\n${RESET_LINK}\n`);
    expect(mail.body).toContain('Der Link gilt 30 Minuten und nur einmal.');
    expect(mail.body).not.toMatch(/\{\w+\}/);
  });

  it('writes the link and its lifetime in English', () => {
    const mail = renderPasswordResetMail('en', { link: RESET_LINK, minutes: 30 });
    expect(mail.subject).toBe('FinTrack: reset your password');
    expect(mail.body).toContain(`\n${RESET_LINK}\n`);
    expect(mail.body).toContain('The link works for 30 minutes and only once.');
  });
});

describe('renderHouseholdInvitationMail', () => {
  const params = {
    link: INVITATION_LINK,
    inviter: 'Erika Musterfrau',
    household: 'Wir zwei',
    canEdit: true,
    days: 7,
  };

  it('names inviter, household and permission in German', () => {
    const mail = renderHouseholdInvitationMail('de', params);
    expect(mail.subject).toBe('FinTrack: Einladung in einen Haushalt');
    expect(mail.body).toContain(
      'Erika Musterfrau lädt dich in den Haushalt „Wir zwei“ in FinTrack ein (darf bearbeiten).',
    );
    expect(mail.body).toContain(`\n${INVITATION_LINK}\n`);
    expect(mail.body).toContain('Die Einladung gilt 7 Tage');
  });

  it('names inviter, household and permission in English', () => {
    const mail = renderHouseholdInvitationMail('en', { ...params, canEdit: false });
    expect(mail.body).toContain(
      'Erika Musterfrau invites you to the household “Wir zwei” in FinTrack (view only).',
    );
    expect(mail.body).toContain('valid for 7 days');
  });

  it('says "Someone" when the inviter has no name any more', () => {
    expect(renderHouseholdInvitationMail('en', { ...params, inviter: null }).body).toContain(
      'Someone invites you',
    );
    expect(renderHouseholdInvitationMail('de', { ...params, inviter: ' \n ' }).body).toContain(
      'Jemand lädt dich',
    );
  });

  it('keeps names on one line and never fills placeholders inside them', () => {
    const mail = renderHouseholdInvitationMail('en', {
      ...params,
      inviter: 'Mallory\r\nBcc: victim@example.test',
      household: '{link} x',
    });
    expect(mail.body).toContain('Mallory Bcc: victim@example.test invites you');
    expect(mail.body).toContain('“{link} x”');
    expect(mail.subject).toBe('FinTrack: invitation to a household');
  });
});

describe('mailSafeText', () => {
  it.each([
    ['a\nb', 'a b'],
    ['  a \t b  ', 'a b'],
    ['a\u0000b', 'a b'],
    ['a b', 'a b'],
    ['Café', 'Café'],
  ])('%j → %j', (input, output) => {
    expect(mailSafeText(input)).toBe(output);
  });
});
