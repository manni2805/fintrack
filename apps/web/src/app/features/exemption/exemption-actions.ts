import { Injectable, inject } from '@angular/core';
import type { PersonInfo } from '@fintrack/shared';
import { TranslocoService } from '@jsverse/transloco';
import { PnSheet } from '@manni2805/pane/sheet';
import { HouseholdsService } from '../../core/households/households.service';
import { HouseholdFeedback } from '../household/household-feedback';
import { PersonSheet, type PersonSheetData } from './person-sheet';

/** What S09 does with persons: opens the sheet and says in a toast how it ended. */
@Injectable({ providedIn: 'root' })
export class ExemptionActions {
  private readonly households = inject(HouseholdsService);
  private readonly feedback = inject(HouseholdFeedback);
  private readonly sheet = inject(PnSheet);
  private readonly transloco = inject(TranslocoService);

  /** B32 for the active household; ends with the new person, if there is one. */
  async addPerson(): Promise<PersonInfo | undefined> {
    const householdId = this.households.activeId();
    if (householdId === null) return undefined;
    const data: PersonSheetData = { householdId };
    const result = await this.sheet.open<PersonInfo | 'gone'>(PersonSheet, data, {
      title: this.transloco.translate('exemption.person.add'),
    }).closed;
    if (result === 'gone') {
      await this.feedback.gone();
      return undefined;
    }
    if (result) this.feedback.done('exemption.person.added', { name: result.name });
    return result;
  }
}
