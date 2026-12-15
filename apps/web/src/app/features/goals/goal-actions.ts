import { Injectable, inject } from '@angular/core';
import type { GoalInfo } from '@fintrack/shared';
import { TranslocoService } from '@jsverse/transloco';
import { PnDialog } from '@manni2805/pane/dialog';
import { PnSheet } from '@manni2805/pane/sheet';
import { AccountsService } from '../../core/accounts/accounts.service';
import { GoalsService } from '../../core/goals/goals.service';
import { HouseholdsService } from '../../core/households/households.service';
import { AccountActions } from '../accounts/account-actions';
import { HouseholdFeedback } from '../household/household-feedback';
import { GoalSheet, type GoalSheetData } from './goal-sheet';

/** What S02 and S03 do with savings goals: open the sheets and say in a toast how it ended. */
@Injectable({ providedIn: 'root' })
export class GoalActions {
  private readonly goals = inject(GoalsService);
  private readonly accounts = inject(AccountsService);
  private readonly accountActions = inject(AccountActions);
  private readonly households = inject(HouseholdsService);
  private readonly feedback = inject(HouseholdFeedback);
  private readonly sheet = inject(PnSheet);
  private readonly dialog = inject(PnDialog);
  private readonly transloco = inject(TranslocoService);

  /** B01 for the active household. A goal needs an account, so without one it offers B09. */
  async add(): Promise<void> {
    const householdId = this.households.activeId();
    if (householdId === null) return;
    if (this.accounts.list() === null) await this.accounts.load();
    // The user may have switched the household while the accounts were loading.
    if (householdId !== this.households.activeId()) return;
    const accounts = this.accounts.list();
    if (accounts === null) return this.feedback.failed(this.accounts.error());
    if (accounts.length === 0) return this.needsAccount();
    const data: GoalSheetData = { householdId };
    const result = await this.sheet.open<GoalInfo | 'gone'>(GoalSheet, data, {
      title: this.transloco.translate('goal.create'),
    }).closed;
    if (result === 'gone') {
      this.feedback.notice('goal.listGone');
      void this.goals.load();
    } else if (result) this.feedback.done('goal.created');
  }

  /** Who may create goals and see the accounts may also create accounts (ADR 0011). */
  private async needsAccount(): Promise<void> {
    const t = (key: string) => this.transloco.translate<string>(key);
    const confirmed = await this.dialog.confirm({
      title: t('goal.needsAccount.title'),
      text: t('goal.needsAccount.text'),
      confirmLabel: t('account.add'),
      cancelLabel: t('common.cancel'),
    });
    if (confirmed) await this.accountActions.add();
  }
}
