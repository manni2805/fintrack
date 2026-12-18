import { Injectable, inject } from '@angular/core';
import type { NotificationInfo, NotificationParams } from '@fintrack/shared';
import { TranslocoService } from '@jsverse/transloco';
import { FormatService } from '../../core/format/format.service';
import { LanguageService } from '../../i18n/language.service';

/** What S18 shows of a notification. */
export interface NotificationText {
  title: string;
  body: string;
}

type Values = Record<string, unknown>;

const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';
const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value);

/**
 * The values of each kind's text (ADR 0026) from its `params`, or `null` when one is missing: the
 * notification is then shown with the neutral text. Amounts stay cents (the transpiler formats every
 * `…Cents` parameter as money, i18n.md); dates are formatted here.
 */
const VALUES: Readonly<
  Record<string, (params: NotificationParams, date: (day: string) => string) => Values | null>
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

  text({ kind, params }: NotificationInfo): NotificationText {
    const lang = this.language.lang();
    const t = (key: string, values: Values = {}) =>
      this.transloco.translate<string>(key, values, lang);
    let values: Values | null = null;
    try {
      const read = Object.hasOwn(VALUES, kind) ? VALUES[kind] : undefined;
      values = read?.(params ?? {}, (day) => this.format.date(day)) ?? null;
    } catch {
      // A date the app cannot read.
    }
    const key = values ? `notification.${kind}` : 'notification.unknown';
    return { title: t(`${key}.title`, values ?? {}), body: t(`${key}.body`, values ?? {}) };
  }
}
