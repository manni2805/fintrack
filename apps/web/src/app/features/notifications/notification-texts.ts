import { Injectable, inject } from '@angular/core';
import {
  ADMIN_NOTIFICATION_EVENTS,
  HOUSEHOLD_ACTIVITY_CHANGES,
  type NotificationInfo,
  type NotificationParams,
  bankByKey,
} from '@fintrack/shared';
import { TranslocoService } from '@jsverse/transloco';
import { FormatService } from '../../core/format/format.service';
import { LanguageService } from '../../i18n/language.service';

/** What S18 shows of a notification. */
export interface NotificationText {
  title: string;
  body: string;
}

type Values = Record<string, unknown>;

/** How values other than dates are written in the reader's language. */
interface Formats {
  percent: (ratio: number) => string;
  list: (items: string[]) => string;
}

const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';
const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value);

/**
 * The values of each kind's text (ADR 0026) from its `params`, or `null` when one is missing: the
 * notification is then shown with the neutral text. Amounts stay cents (the transpiler formats every
 * `…Cents` parameter as money, i18n.md); dates are formatted here.
 */
const VALUES: Readonly<
  Record<
    string,
    (params: NotificationParams, date: (day: string) => string, formats: Formats) => Values | null
  >
> = {
  rateReminder: ({ goalName, amountCents, date }, day) =>
    isText(goalName) && isCount(amountCents) && isText(date)
      ? { goalName, amountCents, date: day(date) }
      : null,
  // Without a catch-up there is one deposit: count 1, its amount the total (i18n.md).
  rateExecuted: ({ goalName, amountCents, date, count, totalCents }, day) =>
    isText(goalName) && isCount(amountCents) && isText(date)
      ? {
          goalName,
          amountCents,
          date: day(date),
          count: isCount(count) ? count : 1,
          totalCents: isCount(totalCents) ? totalCents : amountCents,
        }
      : null,
  goalDue: ({ goalName, date, missingCents }, day) =>
    isText(goalName) && isText(date) && isCount(missingCents)
      ? { goalName, date: day(date), missingCents }
      : null,
  goalReached: ({ goalName, amountCents }) =>
    isText(goalName) && isCount(amountCents) ? { goalName, amountCents } : null,
  accountAttention: ({ accountName, date }, day) =>
    isText(accountName) && isText(date) ? { accountName, date: day(date) } : null,
  // The bank of the catalogue by its name, or the own one; the one or two persons of the holder.
  exemption80: ({ taxYear, bankKey, bankName, personNames, percent }, _, formats) => {
    const bank = isText(bankKey) ? bankByKey(bankKey)?.name : bankName;
    const names = Array.isArray(personNames) && personNames.length > 0 ? personNames : null;
    return isCount(taxYear) && isText(bank) && names?.every(isText) && isCount(percent)
      ? {
          taxYear: String(taxYear),
          bank,
          names: formats.list(names),
          percent: formats.percent(percent / 100),
        }
      : null;
  },
};

/**
 * Renders a notification in the reader's current language from its kind and params (S18,
 * `notification.<kind>.title` / `.body`, i18n.md). A kind the app does not know, or one without the
 * values its text needs, gets the neutral `notification.unknown` text, never an error. Call it in a
 * computed signal or a template: it reads the language, so it follows a switch.
 */
@Injectable({ providedIn: 'root' })
export class NotificationTexts {
  private readonly transloco = inject(TranslocoService);
  private readonly format = inject(FormatService);
  private readonly language = inject(LanguageService);

  text(notification: NotificationInfo, readerId?: string): NotificationText {
    const { kind, params } = notification;
    const lang = this.language.lang();
    const t = (key: string, values: Values = {}) =>
      this.transloco.translate<string>(key, values, lang);
    if (kind === 'householdActivity') {
      const body = this.activity(notification, readerId, t);
      if (body) return { title: t('notification.householdActivity.title'), body };
    }
    if (kind === 'admin' && ADMIN_NOTIFICATION_EVENTS.includes(params?.event as never)) {
      const key = `notification.admin.${params.event}`;
      return { title: t(`${key}.title`), body: t(`${key}.body`) };
    }
    let values: Values | null = null;
    try {
      const read = Object.hasOwn(VALUES, kind) ? VALUES[kind] : undefined;
      const formats: Formats = {
        percent: (ratio) => this.format.percent(ratio),
        list: (items) => new Intl.ListFormat(lang, { type: 'conjunction' }).format(items),
      };
      values = read?.(params ?? {}, (day) => this.format.date(day), formats) ?? null;
    } catch {
      // A date the app cannot read.
    }
    const key = values ? `notification.${kind}` : 'notification.unknown';
    return { title: t(`${key}.title`, values ?? {}), body: t(`${key}.body`, values ?? {}) };
  }

  /**
   * The text of a household activity: one message per change (`notification.householdActivity.<change>`),
   * spoken to the reader when it is about them (`who` = `self`). Without `memberName` the member
   * deleted the account and is “a deleted person”. `null` for a change the app does not know or one
   * without its new value.
   */
  private activity(
    { params, target }: NotificationInfo,
    readerId: string | undefined,
    t: (key: string, values?: Values) => string,
  ): string | null {
    const { change, memberName, role, canEdit } = params ?? {};
    if (!HOUSEHOLD_ACTIVITY_CHANGES.includes(change as never)) return null;
    if (memberName !== undefined && !isText(memberName)) return null;
    const base = 'notification.householdActivity';
    const name = memberName ?? t(`${base}.deletedPerson`);
    const who = readerId && target?.memberId === readerId ? 'self' : 'other';
    switch (change) {
      case 'role':
        return role === 'admin' || role === 'member'
          ? t(`${base}.role`, { name, who, role: t(`household.role.${role}`) })
          : null;
      case 'canEdit':
        return typeof canEdit === 'boolean'
          ? t(`${base}.${canEdit ? 'canEditOn' : 'canEditOff'}`, { name, who })
          : null;
      default:
        return t(`${base}.${change}`, { name });
    }
  }
}
