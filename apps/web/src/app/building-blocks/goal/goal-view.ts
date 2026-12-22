import { Injectable, inject } from '@angular/core';
import { type GoalInfo, goalProgress } from '@fintrack/shared';
import { FormatService } from '../../core/format/format.service';
import { HouseholdDay } from '../../core/households/household-day';

/** What the goal building blocks show of a savings goal; a `GoalInfo` of the API fits as it is. */
export type GoalView = Pick<
  GoalInfo,
  'id' | 'name' | 'icon' | 'savedCents' | 'targetCents' | 'dueDate'
>;

/** The texts of a goal that the card and the row share, formatted in the active language. */
export interface GoalTexts {
  /** `{ date, due }` for `goal.dueLine`, or `null` for `goal.noTargetDate`. */
  due: { date: string; due: string } | null;
  saved: string;
  target: string;
  /** What is still missing until the target, never below zero. */
  missing: string;
  /** Whole percent, rounded down: “100 %” only once the goal is reached, and never more. */
  percent: string;
  /** The saved share of the target for a progress bar or ring, from 0 to 1. */
  share: number;
}

/**
 * Formats a {@link GoalView} for the goal card and the goal rows. Call it in a `computed()`: the
 * formats follow the language through `FormatService`.
 */
@Injectable({ providedIn: 'root' })
export class GoalFormat {
  private readonly format = inject(FormatService);
  private readonly day = inject(HouseholdDay);

  texts(goal: GoalView): GoalTexts {
    const { savedCents, targetCents, dueDate } = goal;
    const { reached, percent, missingCents } = goalProgress(goal);
    return {
      due: dueDate
        ? { date: this.format.date(dueDate), due: this.format.due(dueDate, this.day.today()) }
        : null,
      saved: this.format.money(savedCents),
      target: this.format.money(targetCents),
      missing: this.format.money(missingCents),
      percent: this.format.percent(percent / 100),
      share: reached ? 1 : savedCents / targetCents,
    };
  }
}
