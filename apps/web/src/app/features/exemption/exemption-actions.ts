import { Injectable, inject } from '@angular/core';
import { ErrorCode, type ExemptionYearInfo, type PersonInfo } from '@fintrack/shared';
import { TranslocoService } from '@jsverse/transloco';
import { PnSheet } from '@manni2805/pane/sheet';
import { PageFocus } from '../../building-blocks/page-focus/page-focus';
import {
  type ApiError,
  SessionOverError,
  hasErrorCode,
  toApiError,
} from '../../core/api/api-error';
import type { Message } from '../../core/api/error-message';
import { ExemptionService } from '../../core/exemption/exemption.service';
import { HouseholdsService } from '../../core/households/households.service';
import { HouseholdFeedback, isGone, sheetError } from '../household/household-feedback';
import { AssessmentSheet, type AssessmentSheetData } from './assessment-sheet';
import { OrderSheet, type OrderSheetData, type OrderSheetResult } from './order-sheet';
import type { HolderChoice } from './exemption-choice';
import { PersonSheet, type PersonSheetData, type PersonSheetResult } from './person-sheet';
import { SharesSheet, type SharesSheetData } from './shares-sheet';
import { UsageSheet, type UsageSheetData } from './usage-sheet';

/** Why the orders were not taken over, and what to do next. */
function takeOverMessage(error: ApiError, { taxYear }: ExemptionYearInfo): Message {
  const year = taxYear + 1;
  if (hasErrorCode(error, ErrorCode.EXEMPTION_ALLOWANCE_EXCEEDED)) {
    return { key: 'exemption.takeOver.tooMuch', params: { ...error.params, year, from: taxYear } };
  }
  if (hasErrorCode(error, ErrorCode.EXEMPTION_YEAR_EXISTS)) {
    return { key: 'exemption.takeOver.otherHolder', params: { year } };
  }
  return sheetError(error);
}

/** What S09 and S10 do with persons, orders and usages: opens the sheets, and a toast says how it ended. */
@Injectable({ providedIn: 'root' })
export class ExemptionActions {
  private readonly exemption = inject(ExemptionService);
  private readonly households = inject(HouseholdsService);
  private readonly feedback = inject(HouseholdFeedback);
  private readonly focus = inject(PageFocus);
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

  /** B12, to add an order or to edit one; the sheet says itself how it ended. */
  async openOrder(
    data: Omit<OrderSheetData, 'householdId'>,
  ): Promise<OrderSheetResult | undefined> {
    const householdId = this.households.activeId();
    if (householdId === null) return undefined;
    const title = this.transloco.translate<string>(
      data.order ? 'exemption.orderForm.edit' : 'exemption.orderForm.add',
    );
    const result = await this.sheet.open<OrderSheetResult>(
      OrderSheet,
      { ...data, householdId },
      { title },
    ).closed;
    // The button or the row that opened it may be gone.
    this.focus.keep();
    return result;
  }

  /** B13, or B14 with a usage; the sheet says itself how it ended. */
  async openUsage(data: Omit<UsageSheetData, 'householdId'>): Promise<void> {
    const householdId = this.households.activeId();
    if (householdId === null) return;
    const title = this.transloco.translate<string>(
      data.usage ? 'exemption.usageForm.edit' : 'exemption.usageForm.add',
    );
    await this.sheet.open(UsageSheet, { ...data, householdId }, { title }).closed;
    this.focus.keep();
  }

  /** B15; ends with the year if it was saved. The sheet says itself how it ended. */
  async openAssessment(
    data: Pick<AssessmentSheetData, 'persons' | 'taxYear'>,
  ): Promise<ExemptionYearInfo | undefined> {
    const householdId = this.households.activeId();
    if (householdId === null) return undefined;
    const year = await this.sheet.open<ExemptionYearInfo>(
      AssessmentSheet,
      { ...data, householdId, addPerson: () => this.addPerson() },
      { title: this.transloco.translate('exemption.assessment.title') },
    ).closed;
    this.focus.keep();
    return year;
  }

  /** B33 for a holder, who exists once they have a year; every switch saves itself. */
  async openShares({ id, persons }: HolderChoice): Promise<void> {
    const householdId = this.households.activeId();
    if (householdId === null) return;
    const name = persons.map((person) => person.name).join(' & ');
    const data: SharesSheetData = { householdId, holderId: id, name };
    const title = this.transloco.translate<string>('exemption.shares.title');
    await this.sheet.open(SharesSheet, data, { title }).closed;
    this.focus.keep();
  }

  /**
   * Copies the orders of a year into the next one. If the user can do something about a refusal, the
   * answer is what to say on the page. After a lost answer the years tell whether it was done.
   */
  async takeOver(source: ExemptionYearInfo): Promise<Message | null> {
    const year = source.taxYear + 1;
    try {
      await this.exemption.takeOver(source.id);
    } catch (thrown) {
      const error = toApiError(thrown);
      if (error instanceof SessionOverError) return null;
      await this.exemption.refresh();
      const [person] = source.holder.persons;
      const next = person && this.exemption.yearWith(person.id, year);
      const filled = next?.holder.id === source.holder.id && next.orderCount > 0;
      if (!filled && !isGone(error)) return takeOverMessage(error, source);
      const stored = error.status === 0 || error.status >= 500;
      if (!filled) this.feedback.notice('exemption.takeOver.gone', { year: source.taxYear });
      else if (!stored) this.feedback.notice('exemption.takeOver.notEmpty', { year });
      if (!filled || !stored) return this.keepFocus();
    }
    this.feedback.done('exemption.takeOver.done', { year });
    return this.keepFocus();
  }

  /** The button that was pressed is gone. */
  private keepFocus(): null {
    this.focus.keep();
    return null;
  }

  private open(data: PersonSheetData, title: string): Promise<PersonSheetResult | undefined> {
    return this.sheet.open<PersonSheetResult>(PersonSheet, data, {
      title: this.transloco.translate(title),
    }).closed;
  }
}
