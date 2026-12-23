import type { Language } from './auth.js';
import { type BankKey, bankByKey } from './banks.js';
import { exportText } from './exports.js';
import { mailSafeText } from './mail.js';
import {
  ADMIN_NOTIFICATION_EVENTS,
  type AdminNotificationEvent,
  type LockScreenMode,
  type NotificationKind,
  type NotificationParams,
} from './notifications.js';

/** Where the app opens when a Web Push notification is tapped: the list of notifications (S18). */
export const PUSH_CLICK_PATH = '/notifications';
/** The same for the test notification: the settings it was sent from (S19). */
export const PUSH_TEST_CLICK_PATH = '/settings/notifications';

/** Body of `POST /api/push/subscription`: what `PushSubscription.toJSON()` has, without the rest. */
export interface PushSubscriptionRequest {
  /** The `https` address at the push service of the browser. */
  endpoint: string;
  keys: {
    /** The public key of the browser: 65 bytes, base64url without padding. */
    p256dh: string;
    /** Its authentication secret: 16 bytes, base64url without padding. */
    auth: string;
  };
}

/** Answer of `POST /api/notifications/test`. */
export interface PushTestResponse {
  /** The own devices with Web Push; 0: there is none, and nothing was sent. */
  devices: number;
  /** How many of them the push service accepted the message for. */
  accepted: number;
}

/**
 * What a device receives, encrypted. The shape is the one the service worker of Angular shows on its
 * own (`notification` with `data.onActionClick`). A tap brings an open app to the front, and the app goes
 * to `path` itself, so that nothing typed there is lost; `url` is for when none is open.
 */
export interface PushPayload {
  notification: {
    title: string;
    body: string;
    /** The notification id, so that a repeated message replaces the first one. */
    tag: string;
    lang: Language;
    data: {
      /** The id in `GET /api/notifications`; `null` for the test and for a summary of several. */
      id: string | null;
      path: string;
      onActionClick: { default: { operation: 'focusLastFocusedOrOpen'; url: string } };
    };
  };
}

/** The text of one Web Push notification. */
export interface PushText {
  title: string;
  body: string;
}

/** What the text of a notification depends on. */
export interface PushTextSource {
  kind: NotificationKind;
  params: NotificationParams;
  /** The household activity is about the reader. */
  aboutReader: boolean;
}

/** How a reader wants it. */
export interface PushTextOptions {
  language: Language;
  lockScreen: LockScreenMode;
  /** `YYYY-MM-DD`: dates of another year get the year. */
  today: string;
}

/** A text with everything, and the one without amounts where the first one has some. */
interface Texts {
  title: string;
  body: string;
  noAmounts?: Partial<PushText>;
}

type TextKey =
  | Exclude<NotificationKind, 'householdActivity' | 'admin' | 'rateExecuted'>
  | 'rateExecutedOnce'
  | 'rateExecutedOften';

type ActivityKey = 'joined' | 'left' | 'removed' | 'role' | 'canEditOn' | 'canEditOff';

interface LanguageTexts {
  kinds: Readonly<Record<TextKey, Texts>>;
  admin: Readonly<Record<AdminNotificationEvent, PushText>>;
  activity: {
    title: string;
    other: Readonly<Record<ActivityKey, string>>;
    /** About the reader; the other changes are never told to the member they are about. */
    self: Readonly<Partial<Record<ActivityKey, string>>>;
    deletedPerson: string;
    roles: Readonly<Record<'admin' | 'member', string>>;
  };
  unknown: PushText;
  minimal: PushText;
  several: PushText;
  test: PushText;
}

/**
 * The texts of Web Push (ADR 0031), which the API renders because no app is there to do it. The
 * wording follows `notification.*` of the web app.
 */
export const PUSH_TEXTS: Readonly<Record<Language, LanguageTexts>> = {
  de: {
    kinds: {
      rateReminder: {
        title: 'Sparrate steht an',
        body: 'Am {date} werden {amount} in „{goalName}“ eingezahlt.',
        noAmounts: { body: 'Am {date} steht die Einzahlung in „{goalName}“ an.' },
      },
      rateExecutedOnce: {
        title: 'Sparrate eingezahlt',
        body: 'Am {date} wurden {amount} in „{goalName}“ eingezahlt.',
        noAmounts: { body: 'Am {date} wurde in „{goalName}“ eingezahlt.' },
      },
      rateExecutedOften: {
        title: 'Sparrate eingezahlt',
        body: '{count} Einzahlungen in „{goalName}“, zusammen {total}, die letzte am {date}.',
        noAmounts: { body: '{count} Einzahlungen in „{goalName}“, die letzte am {date}.' },
      },
      goalDue: {
        title: 'Sparziel bald fällig',
        body: '„{goalName}“ ist am {date} fällig. Es fehlen noch {missing}.',
        noAmounts: { body: '„{goalName}“ ist am {date} fällig.' },
      },
      goalReached: {
        title: 'Ziel erreicht',
        body: '„{goalName}“ ist vollständig angespart: {amount}.',
        noAmounts: { body: '„{goalName}“ ist vollständig angespart.' },
      },
      accountAttention: {
        title: 'Kontostand prüfen',
        body: 'Der Kontostand von „{accountName}“ ist seit dem {date} unverändert. Trag den aktuellen Stand ein.',
      },
      exemption80: {
        title: 'Freistellung ab 80 % genutzt',
        body: '{names}: {percent} des Freistellungsauftrags {taxYear} bei {bank} sind genutzt.',
        noAmounts: {
          title: 'Freistellung zum großen Teil genutzt',
          body: '{names}: Der Freistellungsauftrag {taxYear} bei {bank} ist zum großen Teil genutzt.',
        },
      },
    },
    admin: {
      passwordLinkCreated: {
        title: 'Passwort-Link erstellt',
        body: 'Der Administrator hat einen Link zum Zurücksetzen deines Passworts erstellt.',
      },
      secondFactorReset: {
        title: 'Zweiter Faktor zurückgesetzt',
        body: 'Der Administrator hat deine Zwei-Faktor-Anmeldung zurückgesetzt. Richte sie in deinem Profil neu ein.',
      },
      roleReceived: {
        title: 'Du bist jetzt Administrator',
        body: 'Die Administration steht jetzt in deinem Menü.',
      },
      roleLost: {
        title: 'Administrator gewechselt',
        body: 'Du bist nicht mehr Administrator dieses FinTrack.',
      },
    },
    activity: {
      title: 'Aktivität im Haushalt',
      other: {
        joined: '{name} ist dem Haushalt beigetreten.',
        left: '{name} hat den Haushalt verlassen.',
        removed: '{name} wurde aus dem Haushalt entfernt.',
        role: '{name} ist jetzt {role}.',
        canEditOn: '{name} darf jetzt bearbeiten.',
        canEditOff: '{name} darf nicht mehr bearbeiten.',
      },
      self: {
        role: 'Du bist jetzt {role}.',
        canEditOn: 'Du darfst jetzt bearbeiten.',
        canEditOff: 'Du darfst nicht mehr bearbeiten.',
      },
      deletedPerson: 'Eine gelöschte Person',
      roles: { admin: 'Verwalter', member: 'Mitglied' },
    },
    unknown: { title: 'Mitteilung', body: 'Es gibt etwas Neues.' },
    minimal: { title: 'Neue Mitteilung', body: '' },
    several: { title: '{count} neue Mitteilungen', body: 'Öffne FinTrack, um sie zu lesen.' },
    test: { title: 'Test-Mitteilung', body: 'Mitteilungen kommen auf diesem Gerät an.' },
  },
  en: {
    kinds: {
      rateReminder: {
        title: 'Upcoming savings rate',
        body: 'On {date}, {amount} will be paid into “{goalName}”.',
        noAmounts: { body: 'The deposit into “{goalName}” is due on {date}.' },
      },
      rateExecutedOnce: {
        title: 'Savings rate paid in',
        body: 'On {date}, {amount} was paid into “{goalName}”.',
        noAmounts: { body: 'A deposit was paid into “{goalName}” on {date}.' },
      },
      rateExecutedOften: {
        title: 'Savings rate paid in',
        body: '{count} deposits into “{goalName}”, {total} in total, the last on {date}.',
        noAmounts: { body: '{count} deposits into “{goalName}”, the last on {date}.' },
      },
      goalDue: {
        title: 'Savings goal due soon',
        body: '“{goalName}” is due on {date}. {missing} still missing.',
        noAmounts: { body: '“{goalName}” is due on {date}.' },
      },
      goalReached: {
        title: 'Goal reached',
        body: '“{goalName}” is fully saved: {amount}.',
        noAmounts: { body: '“{goalName}” is fully saved.' },
      },
      accountAttention: {
        title: 'Check balance',
        body: 'The balance of “{accountName}” hasn’t been updated since {date}. Enter the current balance.',
      },
      exemption80: {
        title: 'Tax exemption 80% used',
        body: '{names}: {percent} of the {taxYear} exemption order at {bank} is used.',
        noAmounts: {
          title: 'Tax exemption mostly used',
          body: '{names}: most of the {taxYear} exemption order at {bank} is used.',
        },
      },
    },
    admin: {
      passwordLinkCreated: {
        title: 'Password link created',
        body: 'The administrator created a link to reset your password.',
      },
      secondFactorReset: {
        title: 'Second factor reset',
        body: 'The administrator reset your two-factor sign-in. Set it up again in your profile.',
      },
      roleReceived: {
        title: 'You are now the administrator',
        body: 'The administration is now in your menu.',
      },
      roleLost: {
        title: 'Administrator changed',
        body: 'You are no longer the administrator of this FinTrack.',
      },
    },
    activity: {
      title: 'Household activity',
      other: {
        joined: '{name} joined the household.',
        left: '{name} left the household.',
        removed: '{name} was removed from the household.',
        role: '{name}’s role is now {role}.',
        canEditOn: '{name} may now edit.',
        canEditOff: '{name} may no longer edit.',
      },
      self: {
        role: 'Your role is now {role}.',
        canEditOn: 'You may now edit.',
        canEditOff: 'You may no longer edit.',
      },
      deletedPerson: 'A deleted person',
      roles: { admin: 'Manager', member: 'Member' },
    },
    unknown: { title: 'Notification', body: 'There is something new.' },
    minimal: { title: 'New notification', body: '' },
    several: { title: '{count} new notifications', body: 'Open FinTrack to read them.' },
    test: { title: 'Test notification', body: 'Notifications arrive on this device.' },
  },
};

type Values = Record<string, string | number>;
interface Filled {
  key: TextKey;
  values: Values;
}

const localeOf = (language: Language) => (language === 'de' ? 'de-DE' : 'en-GB');

const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';
const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value);
const isDay = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

/** The text key of a kind and its values, or `null` when the notification lacks one. */
function valuesOf({ kind, params }: PushTextSource, options: PushTextOptions): Filled | null {
  const locale = localeOf(options.language);
  const money = (cents: number) =>
    new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(cents / 100);
  const day = (date: string) =>
    new Intl.DateTimeFormat(locale, {
      timeZone: 'UTC',
      day: 'numeric',
      month: 'long',
      ...(date.slice(0, 4) === options.today.slice(0, 4) ? {} : { year: 'numeric' }),
    }).format(new Date(`${date}T00:00:00Z`));

  const { accountName, amountCents, missingCents, date, count, totalCents } = params;
  const goalName = isText(params.goalName) ? mailSafeText(params.goalName) : null;
  switch (kind) {
    case 'rateReminder':
      if (goalName === null || !isCount(amountCents) || !isDay(date)) return null;
      return { key: kind, values: { goalName, amount: money(amountCents), date: day(date) } };
    case 'rateExecuted': {
      if (goalName === null || !isCount(amountCents) || !isDay(date)) return null;
      const values = { goalName, amount: money(amountCents), date: day(date) };
      return isCount(count) && count > 1 && isCount(totalCents)
        ? { key: 'rateExecutedOften', values: { ...values, count, total: money(totalCents) } }
        : { key: 'rateExecutedOnce', values };
    }
    case 'goalDue':
      if (goalName === null || !isDay(date) || !isCount(missingCents)) return null;
      return { key: kind, values: { goalName, date: day(date), missing: money(missingCents) } };
    case 'goalReached':
      if (goalName === null || !isCount(amountCents)) return null;
      return { key: kind, values: { goalName, amount: money(amountCents) } };
    case 'accountAttention':
      if (!isText(accountName) || !isDay(date)) return null;
      return { key: kind, values: { accountName: mailSafeText(accountName), date: day(date) } };
    case 'exemption80':
      return exemptionValues(params, locale);
    default:
      return null;
  }
}

function exemptionValues(params: NotificationParams, locale: string): Filled | null {
  const { taxYear, bankKey, bankName, personNames, percent } = params;
  const bank = isText(bankKey) ? bankByKey(bankKey as BankKey)?.name : bankName;
  const names = Array.isArray(personNames) ? personNames.filter(isText).map(mailSafeText) : [];
  if (!isCount(taxYear) || !isText(bank) || names.length === 0 || !isCount(percent)) return null;
  return {
    key: 'exemption80',
    values: {
      taxYear: String(taxYear),
      bank: mailSafeText(bank),
      names: new Intl.ListFormat(locale, { type: 'conjunction' }).format(names),
      percent: new Intl.NumberFormat(locale, { style: 'percent' }).format(percent / 100),
    },
  };
}

function activityText(
  { params, aboutReader }: PushTextSource,
  { activity }: LanguageTexts,
): PushText | null {
  const { change, memberName, role, canEdit } = params;
  const name = isText(memberName) ? mailSafeText(memberName) : activity.deletedPerson;
  const text = (key: ActivityKey, values: Values = {}): PushText => ({
    title: activity.title,
    body: exportText((aboutReader ? activity.self[key] : undefined) ?? activity.other[key], {
      name,
      ...values,
    }),
  });
  switch (change) {
    case 'joined':
    case 'left':
    case 'removed':
      return text(change);
    case 'role':
      return role === 'admin' || role === 'member'
        ? text('role', { role: activity.roles[role] })
        : null;
    case 'canEdit':
      return typeof canEdit === 'boolean' ? text(canEdit ? 'canEditOn' : 'canEditOff') : null;
    default:
      return null;
  }
}

/**
 * The text of a notification for the lock screen (S19): `full` has names and amounts, `noAmounts`
 * the names only, `minimal` neither. A notification without the values its text needs gets a neutral
 * one.
 */
export function renderPush(source: PushTextSource, options: PushTextOptions): PushText {
  const texts = PUSH_TEXTS[options.language];
  if (options.lockScreen === 'minimal') return texts.minimal;
  const { kind, params } = source;
  if (kind === 'householdActivity') return activityText(source, texts) ?? texts.unknown;
  if (kind === 'admin') {
    const { event } = params;
    return event !== undefined && ADMIN_NOTIFICATION_EVENTS.includes(event)
      ? texts.admin[event]
      : texts.unknown;
  }
  const filled = valuesOf(source, options);
  if (filled === null) return texts.unknown;
  const { title, body, noAmounts } = texts.kinds[filled.key];
  const chosen = options.lockScreen === 'full' ? { title, body } : { title, body, ...noAmounts };
  return { title: chosen.title, body: exportText(chosen.body, filled.values) };
}

/** One text for several notifications at once: how many, and nothing of what they tell. */
export function renderPushSummary(
  count: number,
  { language, lockScreen }: Pick<PushTextOptions, 'language' | 'lockScreen'>,
): PushText {
  const texts = PUSH_TEXTS[language];
  if (lockScreen === 'minimal') return texts.minimal;
  return { title: exportText(texts.several.title, { count }), body: texts.several.body };
}

/** The test notification (S19). */
export const renderPushTest = (language: Language): PushText => PUSH_TEXTS[language].test;
