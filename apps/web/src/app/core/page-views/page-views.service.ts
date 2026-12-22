import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  PageKey,
  PageViewsUpdate,
  PreferencesResponse,
  PreferencesUpdateRequest,
} from '@fintrack/shared';
import { HouseholdsService } from '../households/households.service';

/** The sections of a page to show or hide; `null` is “Reset”. */
export type SectionsUpdate<Page extends PageKey = PageKey> = Exclude<
  PageViewsUpdate[Page],
  undefined
>;

/** Which sections of the pages the user sees (B23), per household: `pageViews` of the preferences. */
@Injectable({ providedIn: 'root' })
export class PageViewsService {
  private readonly http = inject(HttpClient);
  private readonly households = inject(HouseholdsService);

  /**
   * Which sections of a page the user sees in this household – only those to change, or `null` to put
   * all back to their defaults.
   */
  async save<Page extends PageKey>(
    householdId: string,
    page: Page,
    changes: SectionsUpdate<Page>,
  ): Promise<void> {
    const body: PreferencesUpdateRequest = { pageViews: { [householdId]: { [page]: changes } } };
    await this.households.send(this.http.patch<PreferencesResponse>('/api/me/preferences', body));
  }
}
