import { DOCUMENT } from '@angular/common';
import {
  type ElementRef,
  Injectable,
  Injector,
  type Signal,
  afterNextRender,
  inject,
} from '@angular/core';
import type { PageKey } from '@fintrack/shared';
import { TranslocoService } from '@jsverse/transloco';
import { PnSheet } from '@manni2805/pane/sheet';
import { isFocusLost } from '../../building-blocks/page-focus/page-focus';
import { HouseholdsService } from '../../core/households/households.service';
import { ViewSheet, type ViewSheetData } from './view-sheet';

/** Opens “View” (B23) for a page of the active household. */
@Injectable({ providedIn: 'root' })
export class ViewActions {
  private readonly households = inject(HouseholdsService);
  private readonly sheet = inject(PnSheet);
  private readonly transloco = inject(TranslocoService);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);

  /**
   * After a change the focus goes to `more`, the button “More actions” of the page, if what opened
   * the sheet went with the change.
   */
  async open<Page extends PageKey>(
    view: Omit<ViewSheetData<Page>, 'householdId' | 'householdName'>,
    more: Signal<ElementRef<HTMLElement> | undefined>,
  ): Promise<void> {
    const household = this.households.active();
    if (!household) return;
    const t = (key: string) => this.transloco.translate<string>(key);
    const data: ViewSheetData<Page> = {
      ...view,
      householdId: household.id,
      householdName: household.name ?? t('household.privateName'),
    };
    const { closed } = this.sheet.open<true>(ViewSheet, data, { title: t('view.title') });
    if (!(await closed)) return;
    afterNextRender(
      () => {
        if (isFocusLost(this.document)) more()?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }
}
