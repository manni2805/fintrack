import { DOCUMENT, Location } from '@angular/common';
import { inject } from '@angular/core';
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

/** The record that was opened from a list, and how far the list was scrolled then. */
export interface OpenedRecord {
  id: string;
  scrollY: number;
}

/** What a page keeps in its entry of the history: no names and no amounts. */
interface PageState {
  /** There is a page of the app to go back to. */
  fromPage?: boolean;
  opened?: OpenedRecord;
  /** The filters of the page are open below 840 px. */
  filtersOpen?: boolean;
}

const ENDS = [NavigationEnd, NavigationCancel, NavigationError, NavigationSkipped];

/**
 * The way to the sub-pages of a feature and back to where the user came from, for the service of that
 * feature: extend it with a method for each page.
 */
export abstract class PageHistory {
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly window = inject(DOCUMENT).defaultView;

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

  /** Whether the filters were left open, so that after Back everything is at its place. */
  filtersOpen(): boolean {
    return this.state().filtersOpen ?? false;
  }

  keepFiltersOpen(filtersOpen: boolean): void {
    this.remember({ ...this.state(), filtersOpen });
  }

  /** After a way back the record that was opened with `goToRecord()`, only once; otherwise `null`. */
  takeOpened(): OpenedRecord | null {
    const { opened, ...rest } = this.state();
    if (!opened) return null;
    this.remember(rest);
    return opened;
  }

  /**
   * Leaves the page and resolves when the other one is open. It goes back in the history, so that the
   * page before has its own state again (its segment, its filters) and a deleted record is not a step
   * of the history. A direct visit has no such page and goes to `otherwise`.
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

  protected async go(commands: string[], queryParams: Params = {}): Promise<void> {
    const state: PageState = { fromPage: true };
    await this.router.navigate(commands, { queryParams, state });
  }

  /** `go()` to the page of a record; the page before remembers which one it was. */
  protected goToRecord(commands: string[], id: string): void {
    const opened: OpenedRecord = { id, scrollY: this.window?.scrollY ?? 0 };
    this.remember({ ...this.state(), opened });
    void this.go([...commands, id]);
  }

  private state(): PageState {
    return (this.location.getState() ?? {}) as PageState;
  }

  private remember(state: PageState): void {
    this.location.replaceState(this.location.path(true), '', state);
  }
}
