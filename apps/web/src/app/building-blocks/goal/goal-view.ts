import { Injectable, inject } from '@angular/core';
import { FormatService } from '../../core/format/format.service';

/**
 * What the goal building blocks show of a savings goal. The goals slice maps the API response to
 * it; amounts are whole cents of the current cycle.
 */
export interface GoalView {
  id: string;
  name: string;
  /** One of `GOAL_ICONS` (`goal.icon` in the data model). */
  icon: string;
  savedCents: number;
  targetCents: number;
  /** The due date as `YYYY-MM-DD`, or `null` for a goal without a target date. */
  dueDate: string | null;
}

/** The saved share of the target for a progress bar or ring, from 0 to 1. */
export function goalShare(savedCents: number, targetCents: number): number {
  if (targetCents <= 0) return savedCents > 0 ? 1 : 0;
  return Math.min(Math.max(savedCents / targetCents, 0), 1);
}

/**
 * The saved share as a ratio of whole percent, rounded down (`FormatService.percent()` shows it),
 * so that "100 %" appears only once the goal is reached. Above the target it keeps counting
 * (a goal whose target was lowered below the saved amount).
 */
export function goalPercent(savedCents: number, targetCents: number): number {
  if (targetCents <= 0) return savedCents > 0 ? 1 : 0;
  // Whole cents: saved × 100 stays a safe integer up to MAX_AMOUNT_CENTS.
  return Math.floor((Math.max(savedCents, 0) * 100) / targetCents) / 100;
}

/** The texts of a goal that the card and the row share, formatted in the active language. */
export interface GoalTexts {
  /** `{ date, due }` for `goal.dueLine`, or `null` for `goal.noTargetDate`. */
  due: { date: string; due: string } | null;
  saved: string;
  target: string;
  percent: string;
  share: number;
}

/**
 * Formats a {@link GoalView} for the goal card and the goal rows. Call it in a `computed()`: the
 * formats follow the language through `FormatService`.
 */
@Injectable({ providedIn: 'root' })
export class GoalFormat {
  private readonly format = inject(FormatService);

  texts(goal: GoalView): GoalTexts {
    const { savedCents, targetCents, dueDate } = goal;
    return {
      due: dueDate ? { date: this.format.date(dueDate), due: this.format.due(dueDate) } : null,
      saved: this.format.money(savedCents),
      target: this.format.money(targetCents),
      percent: this.format.percent(goalPercent(savedCents, targetCents)),
      share: goalShare(savedCents, targetCents),
    };
  }
}
