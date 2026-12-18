// The form of a savings rate (B06, B07) for specs. Used by specs only.
import type { GoalInfo, RateInfo, RateWriteResponse } from '@fintrack/shared';
import { goalInfo } from './accounts';
import { rateInfo } from './goals';
import { textOf } from './test-app';

/** €130.00 of €520.00 saved, with rates that the user can see. */
export const insurance = (overrides: Partial<GoalInfo> = {}): GoalInfo =>
  goalInfo({
    name: 'Kfz-Versicherung',
    targetCents: 52_000,
    savedCents: 13_000,
    rates: { activeCount: 0, single: null },
    ...overrides,
  });

/** What the API answers to a write that booked nothing, unless `more` says otherwise. */
export const rateAnswer = (
  rate: Partial<RateInfo> = {},
  goal: Partial<GoalInfo> = {},
  more: Partial<RateWriteResponse> = {},
): RateWriteResponse => ({
  rate: rateInfo(rate),
  goals: [insurance(goal)],
  events: [],
  ...more,
});

/** Chooses the radio labelled `label` as a user would. */
export function pick(root: ParentNode, label: string): void {
  const option = [...root.querySelectorAll('pn-radio-group label')].find(
    (one) => textOf(one) === label,
  );
  if (!option) throw new Error(`no choice "${label}"`);
  (option as HTMLElement).click();
}

/** The Pane field around the control named `name`, with its label, hint and error. */
export const fieldText = (root: ParentNode, name: string): string =>
  textOf(
    root
      .querySelector(`:is(input, select)[name="${name}"]`)
      ?.closest('pn-text-field, pn-date-field, pn-select, pn-text-area'),
  );
