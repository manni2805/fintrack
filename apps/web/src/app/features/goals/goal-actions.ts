import { Injectable, inject } from '@angular/core';
import type { GoalInfo } from '@fintrack/shared';
import { TranslocoService } from '@jsverse/transloco';
import { PnDialog } from '@manni2805/pane/dialog';
import { PnSheet } from '@manni2805/pane/sheet';
import { AccountsService } from '../../core/accounts/accounts.service';
import { GoalsService } from '../../core/goals/goals.service';
import { HouseholdsService } from '../../core/households/households.service';
import { Connectivity } from '../../core/network/connectivity';
import { AccountActions } from '../accounts/account-actions';
import { HouseholdFeedback, isGone } from '../household/household-feedback';
import { GoalSheet, type GoalSheetData } from './goal-sheet';

/**
 * How editing ended: the changed goal, `gone` when it no longer exists for the user (a toast has
 * said so), or `undefined` when nothing changed.
 */
export type GoalResult = GoalInfo | 'gone' | undefined;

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
  private readonly online = inject(Connectivity).online;

  /** B01 for the active household. A goal needs an account, so without one B09 comes first. */
  async add(): Promise<void> {
    const householdId = this.households.activeId();
    if (householdId === null) return;
    if (this.accounts.list() === null) await this.accounts.load();
    // The user may have switched the household while the accounts were loading.
    if (householdId !== this.households.activeId()) return;
    const accounts = this.accounts.list();
    if (accounts === null) return this.feedback.failed(this.accounts.error());
    if (accounts.length === 0) {
      const added = await this.needsAccount();
      if (!added || householdId !== this.households.activeId()) return;
    }
    const data: GoalSheetData = { householdId };
    const result = await this.sheet.open<GoalInfo | 'gone'>(GoalSheet, data, {
      title: this.transloco.translate('goal.create'),
    }).closed;
    if (result === 'gone') this.gone('goal.listGone');
    else if (result) this.feedback.done('goal.created');
  }

  /** B02. */
  async edit(goal: GoalInfo): Promise<GoalResult> {
    const data: GoalSheetData = { goal };
    const result = await this.sheet.open<GoalInfo | 'gone'>(GoalSheet, data, {
      title: this.transloco.translate('goal.edit'),
    }).closed;
    if (result === 'gone') return this.gone();
    if (result) this.feedback.done('goal.updated');
    return result;
  }

  /** Asks, then deletes the goal for good with its bookings, savings rates and cycles. */
  async remove(goal: GoalInfo): Promise<'deleted' | 'gone' | undefined> {
    const t = (key: string) =>
      this.transloco.translate<string>(`goal.delete.${key}`, { name: goal.name });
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
      await this.goals.remove(goal.id);
      this.feedback.done('goal.delete.done', { name: goal.name });
      return 'deleted';
    } catch (error) {
      if (isGone(error)) return this.gone();
      await this.feedback.failed(error);
      return undefined;
    }
  }

  /** Deleted or no longer shared meanwhile: says so and reads the list again. */
  private gone(key = 'goal.gone'): 'gone' {
    this.feedback.notice(key);
    void this.goals.load();
    return 'gone';
  }

  /**
   * Explains it and opens B09; whether there is an account now. Who may create goals and see the
   * accounts may also create accounts (ADR 0011).
   */
  private async needsAccount(): Promise<boolean> {
    const t = (key: string) => this.transloco.translate<string>(key);
    const confirmed = await this.dialog.confirm({
      title: t('goal.needsAccount.title'),
      text: t('goal.needsAccount.text'),
      confirmLabel: t('account.add'),
      cancelLabel: t('common.cancel'),
    });
    if (!confirmed) return false;
    const result = await this.accountActions.add();
    return result !== undefined && result !== 'gone';
  }
}
