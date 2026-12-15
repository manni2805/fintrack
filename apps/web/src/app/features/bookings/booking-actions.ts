import { Injectable, inject } from '@angular/core';
import { type BookingInfo, ErrorCode, type GoalInfo } from '@fintrack/shared';
import { TranslocoService } from '@jsverse/transloco';
import { PnDialog } from '@manni2805/pane/dialog';
import { ApiError, hasErrorCode } from '../../core/api/api-error';
import { type Message, errorMessage } from '../../core/api/error-message';
import { rebalance } from '../../core/bookings/balance';
import { BookingsService } from '../../core/bookings/bookings.service';
import { FormatService } from '../../core/format/format.service';
import { GoalsService } from '../../core/goals/goals.service';
import { Connectivity } from '../../core/network/connectivity';
import { HouseholdFeedback, isGone } from '../household/household-feedback';

/**
 * How deleting ended: `gone` when the booking no longer exists for the user (a toast has said so),
 * the reason why it has to stay, or `undefined` when nothing changed.
 */
export type DeleteResult = 'deleted' | 'gone' | Message | undefined;

/** What S05 does with a booking besides editing it. */
@Injectable({ providedIn: 'root' })
export class BookingActions {
  private readonly bookings = inject(BookingsService);
  private readonly goals = inject(GoalsService);
  private readonly feedback = inject(HouseholdFeedback);
  private readonly dialog = inject(PnDialog);
  private readonly transloco = inject(TranslocoService);
  private readonly format = inject(FormatService);
  private readonly online = inject(Connectivity).online;
  /** Deletes whose answer got lost: they may have worked. */
  private readonly unanswered = new Set<string>();

  /** Asks, then deletes the booking. */
  async remove(booking: BookingInfo, goal: GoalInfo): Promise<DeleteResult> {
    const t = (key: string, params?: Record<string, unknown>) =>
      this.transloco.translate<string>(`transaction.delete.${key}`, params);
    const confirmed = await this.dialog.confirm({
      title: t(booking.type === 'in' ? 'titleIn' : 'titleOut'),
      text: [this.consequence(booking, goal), t('undoHint')].filter(Boolean).join(' '),
      confirmLabel: this.transloco.translate('common.delete'),
      cancelLabel: this.transloco.translate('common.cancel'),
      kind: 'destructive',
    });
    if (!confirmed) return undefined;
    if (!this.online()) {
      this.feedback.offline();
      return undefined;
    }
    try {
      await this.bookings.remove(booking.id);
      this.sayDeleted(booking);
      return 'deleted';
    } catch (error) {
      return this.refused(booking, error);
    }
  }

  /** What deleting changes besides the amount, where the app knows it for certain. */
  private consequence(booking: BookingInfo, goal: GoalInfo): string | null {
    const t = (key: string, params: Record<string, unknown>) =>
      this.transloco.translate<string>(`transaction.delete.${key}`, { name: goal.name, ...params });
    if (booking.cycleNo !== goal.cycleNo) return null;
    const { savedCents, problem } = rebalance(goal.savedCents, booking, null);
    if (problem) return null;
    const notReached = goal.savedCents >= goal.targetCents && savedCents < goal.targetCents;
    return t(notReached ? 'notReached' : 'balance', { balance: this.format.money(savedCents) });
  }

  private async refused(booking: BookingInfo, error: unknown): Promise<DeleteResult> {
    if (isGone(error)) {
      void this.goals.load();
      if (this.unanswered.delete(booking.id)) {
        this.sayDeleted(booking);
        return 'deleted';
      }
      this.feedback.notice('transaction.gone');
      return 'gone';
    }
    if (hasErrorCode(error, ErrorCode.CYCLE_COMPLETED)) {
      return { key: 'transaction.delete.cycleCompleted', params: {} };
    }
    if (error instanceof ApiError && error.status === 409) return errorMessage(error);
    if (!(error instanceof ApiError) || error.status === 0 || error.status >= 500) {
      this.unanswered.add(booking.id);
    }
    await this.feedback.failed(error);
    return undefined;
  }

  private sayDeleted({ type }: BookingInfo): void {
    this.feedback.done(`transaction.delete.${type === 'in' ? 'doneIn' : 'doneOut'}`);
  }
}
