import { type AccountInfo, type AccountType, bankByKey } from '@fintrack/shared';

/** The bank of an account: from the catalogue, or an own one; `null` without a bank. */
export function accountBank(account: Pick<AccountInfo, 'bankKey' | 'bankName'>): string | null {
  return (account.bankKey ? bankByKey(account.bankKey)?.name : undefined) ?? account.bankName;
}

/** The icon of an account without a bank (meanings of the Pane brand book, Iconography). */
export const ACCOUNT_ICONS: Record<AccountType, string> = {
  checking: 'wallet',
  savings: 'banknote',
  depot: 'trending-up',
  cash: 'coins',
  other: 'wallet',
};
