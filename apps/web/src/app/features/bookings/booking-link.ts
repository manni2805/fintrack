import { Injectable } from '@angular/core';
import type { Params } from '@angular/router';
import type { BookingFilter } from '../../core/bookings/bookings.service';
import { PageHistory } from '../../core/routing/page-history';
import { addressParams } from './booking-filter';

/**
 * The way to the lists of bookings (S04, S08) and to the page of one (S05), and back to where the user
 * came from.
 */
@Injectable({ providedIn: 'root' })
export class BookingLink extends PageHistory {
  /** S05. The page before remembers which booking it was; see `takeOpened()`. */
  open(id: string): void {
    this.goToRecord(['/transactions'], id);
  }

  /** S08, all bookings of the household or those a filter finds. */
  openList(filter: BookingFilter = {}): void {
    void this.go(['/transactions'], addressParams(filter));
  }

  /** S04, the bookings of one goal. */
  openGoalList(goalId: string, queryParams: Params = {}): void {
    void this.go(['/goals', goalId, 'transactions'], queryParams);
  }
}
