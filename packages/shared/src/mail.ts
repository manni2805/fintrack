import type { Language } from './auth.js';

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

interface LanguageTexts {
  passwordReset: MailTemplate;
  householdInvitation: MailTemplate;
  someone: string;
  canEdit: string;
  viewOnly: string;
}

export const MAIL_TEXTS: Readonly<Record<Language, LanguageTexts>> = {
  de: {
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
