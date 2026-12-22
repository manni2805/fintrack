import { Injectable } from '@angular/core';
import { NOTIFICATIONS_URL } from '../../core/notifications/notifications.service';
import { PageHistory } from '../../core/routing/page-history';

/**
 * The way to S18 and from there to a savings goal (S03) or an account (S07). Back goes back in the
 * history, so that the page before still knows where it was opened from itself.
 */
@Injectable({ providedIn: 'root' })
export class NotificationHistory extends PageHistory {
  /** S18, from the bell. */
  openList(): Promise<void> {
    return this.go([NOTIFICATIONS_URL]);
  }

  /** S03. */
  openGoal(id: string): Promise<void> {
    return this.go(['/goals', id]);
  }

  /** S07. */
  openAccount(id: string): Promise<void> {
    return this.go(['/accounts', id]);
  }
}
