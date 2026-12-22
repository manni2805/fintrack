import { Injectable, inject } from '@angular/core';
import type { BookingInfo } from '@fintrack/shared';
import type { Message } from '../../core/api/error-message';
import { BookingsService } from '../../core/bookings/bookings.service';
import { FormatService } from '../../core/format/format.service';
import { UndoToast } from '../household/undo-toast';

/**
 * “Undo” in the toast after a delete (S05): the list of goals follows, and S03 and S07 listen to
 * `BookingsService.restored`.
 */
@Injectable({ providedIn: 'root' })
export class BookingUndo {
  private readonly bookings = inject(BookingsService);
  private readonly toast = inject(UndoToast);
  private readonly format = inject(FormatService);

  /** Says `message` with “Undo”. */
  offer(booking: BookingInfo, message: string): void {
    const { householdId } = booking;
    this.toast.offer(
      { householdId, restore: () => this.restore(booking), goneKey: 'transaction.gone' },
      message,
    );
  }

  private async restore(booking: BookingInfo): Promise<Message> {
    const { goals, events } = await this.bookings.restore(booking.id);
    const restarted = events.find(({ type }) => type === 'cycleRestarted');
    if (!restarted) return { key: `transaction.restored.${booking.type}`, params: {} };
    const name = goals.find((goal) => goal.id === restarted.goalId)?.name ?? '';
    return { key: 'transaction.restarted', params: { name, zero: this.format.money(0) } };
  }
}
