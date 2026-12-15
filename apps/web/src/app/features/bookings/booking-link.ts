import { Location } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import {
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationSkipped,
  Router,
} from '@angular/router';
import { filter, firstValueFrom } from 'rxjs';

/** What a page hands to S05 in the navigation: there is a page of the app to go back to. */
interface BookingPageState {
  fromPage?: boolean;
}

const ENDS = [NavigationEnd, NavigationCancel, NavigationError, NavigationSkipped];

/** The way to the page of a booking (S05) and back to where the user came from. */
@Injectable({ providedIn: 'root' })
export class BookingLink {
  private readonly router = inject(Router);
  private readonly location = inject(Location);

  open(id: string): void {
    const state: BookingPageState = { fromPage: true };
    void this.router.navigateByUrl(`/transactions/${id}`, { state });
  }

  /**
   * Leaves S05 and resolves when the other page is open. It goes back in the history, so that the
   * page before has its own state again (the segment of S02 for “Back” on S03) and a deleted
   * booking is not a step of the history. A direct visit has no such page and goes to `otherwise`.
   */
  async leave(otherwise: string): Promise<void> {
    const { fromPage } = (this.location.getState() ?? {}) as BookingPageState;
    if (!fromPage) {
      await this.router.navigateByUrl(otherwise);
      return;
    }
    const left = firstValueFrom(
      this.router.events.pipe(filter((event) => ENDS.some((End) => event instanceof End))),
    );
    this.location.back();
    await left;
  }
}
