import { Injectable, inject } from '@angular/core';
import type { PageKey } from '@fintrack/shared';
import { TranslocoService } from '@jsverse/transloco';
import { PnSheet } from '@manni2805/pane/sheet';
import { HouseholdsService } from '../../core/households/households.service';
import { ViewSheet, type ViewSheetData } from './view-sheet';

/** Opens “View” (B23) for a page of the active household. */
@Injectable({ providedIn: 'root' })
export class ViewActions {
  private readonly households = inject(HouseholdsService);
  private readonly sheet = inject(PnSheet);
  private readonly transloco = inject(TranslocoService);

  /** `true` once a change is saved and the page is up to date. */
  async open<Page extends PageKey>(
    view: Omit<ViewSheetData<Page>, 'householdId' | 'householdName'>,
  ): Promise<true | undefined> {
    const household = this.households.active();
    if (!household) return undefined;
    const t = (key: string) => this.transloco.translate<string>(key);
    const data: ViewSheetData<Page> = {
      ...view,
      householdId: household.id,
      householdName: household.name ?? t('household.privateName'),
    };
    return this.sheet.open<true>(ViewSheet, data, { title: t('view.title') }).closed;
  }
}
