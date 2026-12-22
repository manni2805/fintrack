import {
  EXEMPTION_TIME_ZONE,
  type ExemptionAssessment,
  type ExemptionHolderInfo,
  type ExemptionYearInfo,
  type PersonInfo,
  assessmentOf,
  calendarDateIn,
  exemptionTaxYears,
} from '@fintrack/shared';

/** Up to this many years are segments; more are a select. */
export const MAX_YEAR_SEGMENTS = 3;

/** For whom S09 shows a year: a holder, or a person who has no year yet and so no holder. */
export interface HolderChoice extends Pick<ExemptionHolderInfo, 'sharedByName'> {
  /** The id of the holder, or of the person without one. */
  id: string;
  assessment: ExemptionAssessment;
  /** One person, or the two of a couple. */
  persons: PersonInfo[];
  /** The user is one of the persons; never in a shared household, where the persons are unknown. */
  own: boolean;
  /** By tax year; empty for a person without a year. */
  years: ExemptionYearInfo[];
}

/** The tax year at `now`, in Germany and not on the device. */
export function currentTaxYear(now: Date): number {
  return Number(calendarDateIn(EXEMPTION_TIME_ZONE, now).slice(0, 4));
}

/** A year as the address names it; anything else is `null`. */
export function readYear(asked: string | null): number | null {
  return asked !== null && /^\d{4}$/.test(asked) ? Number(asked) : null;
}

/**
 * The options of “For”: the holders with years, and the persons who are in none of them. First those
 * with the user, then in the order of the persons, somebody alone before their couple. In a shared
 * household there are only the holders shared into it, and `persons` is empty.
 */
export function holderChoices(
  persons: readonly PersonInfo[],
  years: readonly ExemptionYearInfo[],
): HolderChoice[] {
  const known = new Map(persons.map((person) => [person.id, person]));
  const holders = new Map<string, HolderChoice>();
  const choice = (id: string, members: PersonInfo[]): HolderChoice => ({
    id,
    assessment: assessmentOf(members.map((member) => member.id)),
    persons: members,
    own: members.some(({ hasAccount }) => hasAccount),
    years: [],
  });
  for (const year of [...years].sort((a, b) => a.taxYear - b.taxYear)) {
    const { id, persons: members, householdId, sharedByName } = year.holder;
    const holder = holders.get(id) ?? {
      ...choice(
        id,
        // The list of persons has the newest names; it can be a moment older than the years.
        members.map(
          (member) =>
            known.get(member.id) ?? { ...member, householdId, hasAccount: false, createdAt: '' },
        ),
      ),
      sharedByName,
    };
    holder.years.push(year);
    holders.set(id, holder);
  }
  const placed = new Set([...holders.values()].flatMap((h) => h.persons.map(({ id }) => id)));
  const alone = persons.filter(({ id }) => !placed.has(id)).map((one) => choice(one.id, [one]));

  const place = new Map(persons.map(({ id }, index) => [id, index]));
  const rank = ({ own, persons: members }: HolderChoice) => {
    const first = Math.min(...members.map(({ id }) => place.get(id) ?? persons.length));
    return (own ? 0 : 1_000) + first * 10 + members.length;
  };
  return [...holders.values(), ...alone].sort((a, b) => rank(a) - rank(b));
}

/**
 * The holder of the address, by the id of the holder or of a person alone. Anything else is the
 * user's own: the one with `taxYear`, else with the newest year. In a shared household it is the first
 * one with `taxYear`.
 */
export function chooseHolder(
  choices: readonly HolderChoice[],
  asked: string | null,
  taxYear: number,
): HolderChoice | null {
  const named = choices.find(
    ({ id, assessment, persons }) =>
      id === asked || (assessment === 'single' && persons[0]?.id === asked),
  );
  if (named) return named;
  const own = choices.filter((choice) => choice.own);
  const inYear = ({ years }: HolderChoice) => years.some((year) => year.taxYear === taxYear);
  const newest = (choice: HolderChoice) => choice.years.at(-1)?.taxYear ?? 0;
  return (
    own.find(inYear) ??
    own.sort((a, b) => newest(b) - newest(a))[0] ??
    choices.find(inYear) ??
    choices[0] ??
    null
  );
}

/**
 * The years to choose from: those with data, the current one and, from 1 October on, the next. A
 * person has one exemption year per tax year (`409 EXEMPTION_YEAR_EXISTS`), so a year they have with
 * another holder is left out here: it would look as if there were no orders.
 */
export function yearChoices(
  choice: HolderChoice | null,
  years: readonly ExemptionYearInfo[],
  now: Date,
): number[] {
  const current = currentTaxYear(now);
  const { max } = exemptionTaxYears(now);
  const members = new Set(choice?.persons.map(({ id }) => id));
  const elsewhere = new Set(
    years
      .filter(({ holder }) => holder.id !== choice?.id)
      .filter(({ holder }) => holder.persons.some(({ id }) => members.has(id)))
      .map(({ taxYear }) => taxYear),
  );
  const open = [current, max].filter((year) => !elsewhere.has(year));
  const known = choice?.years.map(({ taxYear }) => taxYear) ?? [];
  return [...new Set([...known, ...open])].sort((a, b) => a - b);
}

/** The year of the address if it can be chosen, else the current one or the nearest before it. */
export function chooseYear(choices: readonly number[], asked: string | null, now: Date): number {
  const year = readYear(asked);
  if (year !== null && choices.includes(year)) return year;
  const current = currentTaxYear(now);
  return choices.filter((choice) => choice <= current).at(-1) ?? choices[0] ?? current;
}
