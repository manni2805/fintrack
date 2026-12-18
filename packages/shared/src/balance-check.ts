import type { AccountInfo } from './accounts.js';

/** “Check balance” appears after this many days, and “Ignore” hides it for as many (S06, S07). */
export const BALANCE_CHECK_DAYS = 30;
const PERIOD_MS = BALANCE_CHECK_DAYS * 24 * 60 * 60 * 1000;

const moreThanPeriodAgo = (time: string, now: Date) => now.getTime() - Date.parse(time) > PERIOD_MS;

/** True if “Check balance” was ignored within the last 30 days. */
export function isBalanceCheckIgnored(
  account: Pick<AccountInfo, 'attentionIgnoredAt'>,
  now: Date,
): boolean {
  return account.attentionIgnoredAt !== null && !moreThanPeriodAgo(account.attentionIgnoredAt, now);
}

/**
 * True if an account shows “Check balance”: its balance was not set for more than 30 days, and the
 * reminder was not ignored within the last 30 days. The API does not send the result, because the
 * web app needs it offline as well; the notification job uses the same function.
 */
export function needsBalanceCheck(
  account: Pick<AccountInfo, 'balanceUpdatedAt' | 'attentionIgnoredAt'>,
  now: Date,
): boolean {
  return moreThanPeriodAgo(account.balanceUpdatedAt, now) && !isBalanceCheckIgnored(account, now);
}

/**
 * The instant from which an account needs “Check balance”: 30 days after its balance was set or
 * the reminder was ignored, whichever was later. `needsBalanceCheck()` is true exactly after it.
 * The notification `accountAttention` names this day, so it comes once per such time.
 */
export function balanceCheckFrom(
  account: Pick<AccountInfo, 'balanceUpdatedAt' | 'attentionIgnoredAt'>,
): Date {
  const set = Date.parse(account.balanceUpdatedAt);
  const ignored =
    account.attentionIgnoredAt === null ? set : Date.parse(account.attentionIgnoredAt);
  return new Date(Math.max(set, ignored) + PERIOD_MS);
}
