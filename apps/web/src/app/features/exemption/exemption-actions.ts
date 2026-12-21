import { Injectable, inject } from '@angular/core';
import type { PersonInfo } from '@fintrack/shared';
import { TranslocoService } from '@jsverse/transloco';
import { PnSheet } from '@manni2805/pane/sheet';
import { ExemptionService } from '../../core/exemption/exemption.service';
import { HouseholdsService } from '../../core/households/households.service';
import { HouseholdFeedback } from '../household/household-feedback';
import { PersonSheet, type PersonSheetData, type PersonSheetResult } from './person-sheet';

/** What S09 does with persons: opens the sheet and says in a toast how it ended. */
@Injectable({ providedIn: 'root' })
export class ExemptionActions {
  private readonly exemption = inject(ExemptionService);
  private readonly households = inject(HouseholdsService);
  private readonly feedback = inject(HouseholdFeedback);
  private readonly sheet = inject(PnSheet);
  private readonly transloco = inject(TranslocoService);

  /** B32 for the active household; ends with the new person, if there is one. */
  async addPerson(): Promise<PersonInfo | undefined> {
    const householdId = this.households.activeId();
    if (householdId === null) return undefined;
    const data: PersonSheetData = { householdId };
    const result = await this.open(data, 'exemption.person.add');
    if (result === 'gone') await this.feedback.gone();
    if (typeof result !== 'object') return undefined;
    this.feedback.done('exemption.person.added', { name: result.name });
    return result;
  }

  /** B32 in edit mode; says whether the person is still there. */
  async editPerson(person: PersonInfo): Promise<boolean> {
    const result = await this.open({ person }, 'exemption.person.edit');
    if (result === 'gone') {
      this.feedback.notice('exemption.person.gone');
      await this.exemption.load();
    } else if (result === 'deleted') {
      this.feedback.done('exemption.person.delete.done', { name: person.name });
    } else if (result) {
      this.feedback.done('exemption.person.updated');
    }
    return typeof result === 'object' || result === undefined;
  }

  private open(data: PersonSheetData, title: string): Promise<PersonSheetResult | undefined> {
    return this.sheet.open<PersonSheetResult>(PersonSheet, data, {
      title: this.transloco.translate(title),
    }).closed;
  }
}
