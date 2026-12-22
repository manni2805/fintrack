import type { Language } from './auth.js';
import type { AdminNotificationEvent } from './notifications.js';

/**
 * Texts of the mails the API sends (ADR 0001, api.md → Language): German and English, plain text.
 * Placeholders in braces are filled by the render functions below. Subjects are fixed texts without user input,
 * so nothing a user typed can reach a mail header.
 */
export interface MailTemplate {
  subject: string;
  body: string;
}

export interface PasswordResetMailParams {
  /** `APP_URL/reset-password#token=…`. */
  link: string;
  /** How long the link works. */
  minutes: number;
}

/** Display names are user input and only ever appear in the body. */
export interface HouseholdInvitationMailParams {
  /** `APP_URL/invitation#token=…`. */
  link: string;
  /** The inviter's display name; `null` (account deleted) reads as “Someone”. */
  inviter: string | null;
  household: string;
  /** The permission the invitee gets. */
  canEdit: boolean;
  /** How long the invitation is valid. */
  days: number;
}

/** What the administrator did that opens the way into an account: only this is mailed as well. */
export type AdminNoticeEvent = Extract<
  AdminNotificationEvent,
  'passwordLinkCreated' | 'secondFactorReset'
>;

/** What the administrator of the instance did (ADR 0030): no link and no name. */
export interface AdminNoticeMailParams {
  event: AdminNoticeEvent;
  at: Date;
}

interface LanguageTexts {
  adminNotice: Readonly<Record<AdminNoticeEvent, MailTemplate>>;
  passwordReset: MailTemplate;
  testMail: MailTemplate;
  householdInvitation: MailTemplate;
  someone: string;
  canEdit: string;
  viewOnly: string;
}

export const MAIL_TEXTS: Readonly<Record<Language, LanguageTexts>> = {
  de: {
    adminNotice: {
      passwordLinkCreated: {
        subject: 'FinTrack: Ein Link zum Zurücksetzen deines Passworts wurde erstellt',
        body: [
          'Hallo,',
          '',
          'am {time} hat der Administrator deines FinTrack einen Link erstellt, mit dem sich dein Passwort zurücksetzen lässt. Bis der Link benutzt wird, gilt dein bisheriges Passwort weiter.',
          '',
          'Wenn du nicht darum gebeten hast, sprich mit der Person, die dieses FinTrack betreibt.',
        ].join('\n'),
      },
      secondFactorReset: {
        subject: 'FinTrack: Deine Zwei-Faktor-Anmeldung wurde zurückgesetzt',
        body: [
          'Hallo,',
          '',
          'am {time} hat der Administrator deines FinTrack deine Zwei-Faktor-Anmeldung zurückgesetzt. Du bist auf allen Geräten abgemeldet, und zum Anmelden genügt jetzt dein Passwort. Richte den zweiten Faktor in deinem Profil neu ein.',
          '',
          'Wenn du nicht darum gebeten hast, sprich mit der Person, die dieses FinTrack betreibt.',
        ].join('\n'),
      },
    },
    passwordReset: {
      subject: 'FinTrack: Passwort zurücksetzen',
      body: [
        'Hallo,',
        '',
        'für dein FinTrack-Konto wurde ein neues Passwort angefordert. Über diesen Link legst du es fest:',
        '',
        '{link}',
        '',
        'Der Link gilt {minutes} Minuten und nur einmal. Ein neuer Link ersetzt diesen.',
        '',
        'Wenn du das nicht warst, kannst du diese Mail ignorieren – dein Passwort bleibt unverändert.',
      ].join('\n'),
    },
    testMail: {
      subject: 'Test-Mail von FinTrack',
      body: 'Der Mailversand funktioniert. Diese Nachricht hast du in der Administration angefordert.',
    },
    householdInvitation: {
      subject: 'FinTrack: Einladung in einen Haushalt',
      body: [
        'Hallo,',
        '',
        '{inviter} lädt dich in den Haushalt „{household}“ in FinTrack ein ({permission}).',
        '',
        'Über diesen Link nimmst du die Einladung an:',
        '',
        '{link}',
        '',
        'Die Einladung gilt {days} Tage, nur einmal und nur für diese E-Mail-Adresse.',
        '',
        'Wenn du niemanden mit diesem Namen kennst, kannst du diese Mail ignorieren.',
      ].join('\n'),
    },
    someone: 'Jemand',
    canEdit: 'darf bearbeiten',
    viewOnly: 'nur ansehen',
  },
  en: {
    adminNotice: {
      passwordLinkCreated: {
        subject: 'FinTrack: a link to reset your password was created',
        body: [
          'Hello,',
          '',
          'On {time} the administrator of your FinTrack created a link that can reset your password. Until the link is used, your current password keeps working.',
          '',
          'If you did not ask for this, talk to the person who runs this FinTrack.',
        ].join('\n'),
      },
      secondFactorReset: {
        subject: 'FinTrack: your two-factor sign-in was reset',
        body: [
          'Hello,',
          '',
          'On {time} the administrator of your FinTrack reset your two-factor sign-in. You are signed out on every device, and your password alone is enough to sign in now. Set up the second factor again in your profile.',
          '',
          'If you did not ask for this, talk to the person who runs this FinTrack.',
        ].join('\n'),
      },
    },
    passwordReset: {
      subject: 'FinTrack: reset your password',
      body: [
        'Hello,',
        '',
        'A new password was requested for your FinTrack account. Set it with this link:',
        '',
        '{link}',
        '',
        'The link works for {minutes} minutes and only once. A newer link replaces it.',
        '',
        'If this wasn’t you, you can ignore this mail – your password stays as it is.',
      ].join('\n'),
    },
    testMail: {
      subject: 'Test mail from FinTrack',
      body: 'Sending mail works. You asked for this message in the administration.',
    },
    householdInvitation: {
      subject: 'FinTrack: invitation to a household',
      body: [
        'Hello,',
        '',
        '{inviter} invites you to the household “{household}” in FinTrack ({permission}).',
        '',
        'Accept the invitation with this link:',
        '',
        '{link}',
        '',
        'The invitation is valid for {days} days, only once and only for this email address.',
        '',
        'If you don’t know anyone by this name, you can ignore this mail.',
      ].join('\n'),
    },
    someone: 'Someone',
    canEdit: 'can edit',
    viewOnly: 'view only',
  },
};

/**
 * A display name or household name as one line of plain text: control characters and line
 * breaks become spaces, runs of spaces one space. Names are validated on input already; this keeps
 * a mail readable whatever is stored.
 */
export function mailSafeText(value: string): string {
  return value
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Fills the placeholders in one pass: a value that contains `{…}` is never filled again. */
function fill(template: MailTemplate, values: Readonly<Record<string, string>>): MailTemplate {
  return {
    subject: template.subject,
    body: template.body.replace(/\{(\w+)\}/g, (match, name: string) => values[name] ?? match),
  };
}

/** The password reset mail (A04) in the recipient's language. */
export function renderPasswordResetMail(
  language: Language,
  params: PasswordResetMailParams,
): MailTemplate {
  return fill(MAIL_TEXTS[language].passwordReset, {
    link: params.link,
    minutes: String(params.minutes),
  });
}

/**
 * A moment as people read it. FinTrack does not know the time zone of a person, so it is the one of
 * its other dates, with its name.
 */
function mailTime(language: Language, at: Date): string {
  return new Intl.DateTimeFormat(language === 'de' ? 'de-DE' : 'en-GB', {
    timeZone: 'Europe/Berlin',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(at);
}

/** The mail about what the administrator did with the account, in the recipient's language. */
export function renderAdminNoticeMail(
  language: Language,
  { event, at }: AdminNoticeMailParams,
): MailTemplate {
  return fill(MAIL_TEXTS[language].adminNotice[event], { time: mailTime(language, at) });
}

/** The test mail of the administrator (S34): nothing in it but the text. */
export const renderTestMail = (language: Language): MailTemplate => MAIL_TEXTS[language].testMail;

/** The household invitation mail (B20, B21) in the inviter's language. */
export function renderHouseholdInvitationMail(
  language: Language,
  params: HouseholdInvitationMailParams,
): MailTemplate {
  const texts = MAIL_TEXTS[language];
  const inviter = params.inviter === null ? '' : mailSafeText(params.inviter);
  return fill(texts.householdInvitation, {
    link: params.link,
    inviter: inviter === '' ? texts.someone : inviter,
    household: mailSafeText(params.household),
    permission: params.canEdit ? texts.canEdit : texts.viewOnly,
    days: String(params.days),
  });
}
