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
import { BookingUndo } from './booking-undo';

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
  private readonly undo = inject(BookingUndo);
  private readonly feedback = inject(HouseholdFeedback);
  private readonly dialog = inject(PnDialog);
  private readonly transloco = inject(TranslocoService);
  private readonly format = inject(FormatService);
  private readonly online = inject(Connectivity).online;
  /** Deletes whose answer got lost: they may have worked. */
  private readonly unanswered = new Set<string>();

  /**
   * Whether deleting the booking certainly reopens its cycle (`cycleReopened`): it is the payout that
   * completed the cycle before the current one, which has no bookings yet. The API does not say which
   * payout that was, so only the single one of its cycle is certain; what cannot be read is not.
   */
  async reopensCycle(booking: BookingInfo, goal: GoalInfo): Promise<boolean> {
    if (booking.type !== 'out' || booking.cycleNo !== goal.cycleNo - 1) return false;
    try {
      const [cycles, current] = await Promise.all([
        this.goals.cycles(goal),
        this.goals.recentBookings(goal),
      ]);
      const cycle = cycles.find(({ cycleNo }) => cycleNo === booking.cycleNo);
      return cycle?.paidOutCents === booking.amountCents && current.length === 0;
    } catch {
      return false;
    }
  }

  /** Asks, then deletes the booking; `reopens` comes from `reopensCycle()`. */
  async remove(booking: BookingInfo, goal: GoalInfo, reopens: boolean): Promise<DeleteResult> {
    const t = (key: string, params?: Record<string, unknown>) =>
      this.transloco.translate<string>(`transaction.delete.${key}`, params);
    const confirmed = await this.dialog.confirm({
      title: t(booking.type === 'in' ? 'titleIn' : 'titleOut'),
      text: [this.consequence(booking, goal, reopens), t('undoHint')].filter(Boolean).join(' '),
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
      const { events } = await this.bookings.remove(booking.id);
      const reopened = events.find(({ type }) => type === 'cycleReopened');
      if (reopened) {
        this.undo.offer(booking, t('doneReopened', { n: reopened.cycleNo, name: goal.name }));
      } else this.offerUndo(booking);
      return 'deleted';
    } catch (error) {
      return this.refused(booking, error);
    }
  }

  /** What deleting changes besides the amount, where the app knows it for certain. */
  private consequence(booking: BookingInfo, goal: GoalInfo, reopens: boolean): string | null {
    const t = (key: string, params: Record<string, unknown>) =>
      this.transloco.translate<string>(`transaction.delete.${key}`, { name: goal.name, ...params });
    if (reopens) return t('reopens', { n: booking.cycleNo });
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
        this.offerUndo(booking);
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

  private offerUndo(booking: BookingInfo): void {
    const key = booking.type === 'in' ? 'doneIn' : 'doneOut';
    this.undo.offer(booking, this.transloco.translate(`transaction.delete.${key}`));
  }
}
