import { Injectable, inject } from '@angular/core';
import { type AccountInfo, BALANCE_CHECK_DAYS, ErrorCode, type GoalInfo } from '@fintrack/shared';
import { TranslocoService } from '@jsverse/transloco';
import { PnDialog } from '@manni2805/pane/dialog';
import { PnSheet } from '@manni2805/pane/sheet';
import { AccountsService } from '../../core/accounts/accounts.service';
import { ApiError } from '../../core/api/api-error';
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

/** An account that still has savings goals cannot be deleted; `goals` is `null` if they are hidden. */
export interface AccountInUse {
  goals: GoalInfo[] | null;
}

/** What S06 and S07 do with accounts: open the sheets and say in a toast how it ended. */
@Injectable({ providedIn: 'root' })
export class AccountActions {
  private readonly accounts = inject(AccountsService);
  private readonly households = inject(HouseholdsService);
  private readonly feedback = inject(HouseholdFeedback);
  private readonly sheet = inject(PnSheet);
  private readonly dialog = inject(PnDialog);
  private readonly transloco = inject(TranslocoService);
  private readonly online = inject(Connectivity).online;

  /** B09 for the active household; ends with the new account, if there is one. */
  async add(): Promise<AccountResult> {
    const householdId = this.households.activeId();
    if (householdId === null) return undefined;
    const data: AccountSheetData = { householdId };
    const result = await this.sheet.open<AccountInfo | 'gone'>(AccountSheet, data, {
      title: this.transloco.translate('account.add'),
    }).closed;
    if (result === 'gone') return this.gone('account.listGone');
    if (result) this.feedback.done('account.added');
    return result;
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

  /**
   * Asks, then deletes the account for good. If savings goals still use it, the API says so without
   * naming them, because an owner may not see them; those the user can see are read here.
   */
  async remove(account: AccountInfo): Promise<'deleted' | 'gone' | AccountInUse | undefined> {
    const t = (key: string) =>
      this.transloco.translate<string>(`account.delete.${key}`, { name: account.name });
    const confirmed = await this.dialog.confirm({
      title: t('title'),
      text: t('text'),
      confirmLabel: t('action'),
      cancelLabel: this.transloco.translate('common.cancel'),
      kind: 'destructive',
    });
    if (!confirmed) return undefined;
    if (!this.online()) {
      this.feedback.offline();
      return undefined;
    }
    try {
      await this.accounts.remove(account.id);
      this.feedback.done('account.delete.done', { name: account.name });
      return 'deleted';
    } catch (error) {
      if (isGone(error)) return this.gone();
      if (error instanceof ApiError && error.code === ErrorCode.ACCOUNT_HAS_GOALS) {
        try {
          return { goals: await this.accounts.goals(account) };
        } catch {
          // Without the goals the toast below still says why.
        }
      }
      await this.feedback.failed(error);
      return undefined;
    }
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
