import { DOCUMENT, Location } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import {
  type ActivatedRoute,
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationSkipped,
  type Params,
  Router,
} from '@angular/router';
import { filter, firstValueFrom } from 'rxjs';
import type { BookingFilter } from '../../core/bookings/bookings.service';
import { addressParams } from './booking-filter';

/** The booking that was opened from a list, and how far the list was scrolled then. */
export interface OpenedBooking {
  id: string;
  scrollY: number;
}

/** What these pages keep in their entry of the history: no names and no amounts. */
interface BookingPageState {
  /** There is a page of the app to go back to. */
  fromPage?: boolean;
  opened?: OpenedBooking;
  /** The filters of S08 are open below 840 px. */
  filtersOpen?: boolean;
}

const ENDS = [NavigationEnd, NavigationCancel, NavigationError, NavigationSkipped];

/**
 * The way to the lists of bookings (S04, S08) and to the page of one (S05), and back to where the user
 * came from.
 */
@Injectable({ providedIn: 'root' })
export class BookingLink {
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly window = inject(DOCUMENT).defaultView;

  /** S05. The page before remembers which booking it was; see `takeOpened()`. */
  open(id: string): void {
    const opened: OpenedBooking = { id, scrollY: this.window?.scrollY ?? 0 };
    this.remember({ ...this.state(), opened });
    this.go(['/transactions', id]);
  }

  /** S08, all bookings of the household or those a filter finds. */
  openList(filter: BookingFilter = {}): void {
    this.go(['/transactions'], addressParams(filter));
  }

  /** S04, the bookings of one goal. */
  openGoalList(goalId: string, queryParams: Params = {}): void {
    this.go(['/goals', goalId, 'transactions'], queryParams);
  }

  /** Changes the filter or the page of the open list. It is no step of the history: Back leaves it. */
  changeQuery(relativeTo: ActivatedRoute, queryParams: Params): void {
    const { fromPage = false, filtersOpen = false } = this.state();
    void this.router.navigate([], {
      relativeTo,
      queryParams,
      replaceUrl: true,
      state: { fromPage, filtersOpen },
    });
  }

  /** Whether the filters of S08 were left open, so that after Back everything is at its place. */
  filtersOpen(): boolean {
    return this.state().filtersOpen ?? false;
  }

  keepFiltersOpen(filtersOpen: boolean): void {
    this.remember({ ...this.state(), filtersOpen });
  }

  /** After a way back from S05 the booking that was opened, only once; otherwise `null`. */
  takeOpened(): OpenedBooking | null {
    const { opened, ...rest } = this.state();
    if (!opened) return null;
    this.remember(rest);
    return opened;
  }

  /**
   * Leaves S04, S05 or S08 and resolves when the other page is open. It goes back in the history, so
   * that the page before has its own state again (the segment of S02 for “Back” on S03, the filters of
   * S08) and a deleted booking is not a step of the history. A direct visit has no such page and goes
   * to `otherwise`.
   */
  async leave(otherwise: string): Promise<void> {
    if (!this.state().fromPage) {
      await this.router.navigateByUrl(otherwise);
      return;
    }
    const left = firstValueFrom(
      this.router.events.pipe(filter((event) => ENDS.some((End) => event instanceof End))),
    );
    this.location.back();
    await left;
  }

  private go(commands: string[], queryParams: Params = {}): void {
    const state: BookingPageState = { fromPage: true };
    void this.router.navigate(commands, { queryParams, state });
  }

  private state(): BookingPageState {
    return (this.location.getState() ?? {}) as BookingPageState;
  }

  private remember(state: BookingPageState): void {
    this.location.replaceState(this.location.path(true), '', state);
  }
}
