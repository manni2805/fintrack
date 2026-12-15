import { Injectable, inject } from '@angular/core';
import { type AccountInfo, BALANCE_CHECK_DAYS } from '@fintrack/shared';
import { TranslocoService } from '@jsverse/transloco';
import { PnSheet } from '@manni2805/pane/sheet';
import { AccountsService } from '../../core/accounts/accounts.service';
import { HouseholdsService } from '../../core/households/households.service';
import { Connectivity } from '../../core/network/connectivity';
import { HouseholdFeedback, isGone } from '../household/household-feedback';
import { AccountSheet, type AccountSheetData } from './account-sheet';
import { BalanceSheet, type BalanceSheetData } from './balance-sheet';

/**
 * How an action ended: the changed account, `gone` when it no longer exists for the user (a toast
 * has said so), or `undefined` when nothing changed.
 */
export type AccountResult = AccountInfo | 'gone' | undefined;

/** What S06 and S07 do with accounts: open the sheets and say in a toast how it ended. */
@Injectable({ providedIn: 'root' })
export class AccountActions {
  private readonly accounts = inject(AccountsService);
  private readonly households = inject(HouseholdsService);
  private readonly feedback = inject(HouseholdFeedback);
  private readonly sheet = inject(PnSheet);
  private readonly transloco = inject(TranslocoService);
  private readonly online = inject(Connectivity).online;

  /** B09 for the active household. */
  async add(): Promise<void> {
    const householdId = this.households.activeId();
    if (householdId === null) return;
    const data: AccountSheetData = { householdId };
    const result = await this.sheet.open<AccountInfo | 'gone'>(AccountSheet, data, {
      title: this.transloco.translate('account.add'),
    }).closed;
    if (result === 'gone') this.gone('account.listGone');
    else if (result) this.feedback.done('account.added');
  }

  /** B09 in edit mode. */
  async edit(account: AccountInfo): Promise<AccountResult> {
    const data: AccountSheetData = { account };
    const result = await this.sheet.open<AccountInfo | 'gone'>(AccountSheet, data, {
      title: this.transloco.translate('account.edit'),
    }).closed;
    if (result === 'gone') return this.gone();
    if (result) this.feedback.done('account.updated');
    return result;
  }

  /** B10. */
  async changeBalance(account: AccountInfo): Promise<AccountResult> {
    const data: BalanceSheetData = { account };
    const result = await this.sheet.open<AccountInfo | 'gone'>(BalanceSheet, data, {
      title: this.transloco.translate('account.changeBalance'),
    }).closed;
    if (result === 'gone') return this.gone();
    if (result) this.feedback.done('account.balanceSaved');
    return result;
  }

  /** “Ignore” on S07. */
  async ignoreCheck(account: AccountInfo): Promise<AccountResult> {
    if (!this.online()) {
      this.feedback.offline();
      return undefined;
    }
    try {
      const saved = await this.accounts.ignoreCheck(account.id);
      this.feedback.done('account.ignored', { days: BALANCE_CHECK_DAYS });
      return saved;
    } catch (error) {
      return this.failed(error);
    }
  }

  private async failed(error: unknown): Promise<AccountResult> {
    if (isGone(error)) return this.gone();
    await this.feedback.failed(error);
    return undefined;
  }

  /** Deleted or no longer shared meanwhile: says so and reads the list again. */
  private gone(key = 'account.gone'): 'gone' {
    this.feedback.notice(key);
    void this.accounts.load();
    return 'gone';
  }
}
