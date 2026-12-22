/** Entries of one day, in the order they came. */
export interface DayGroup<T> {
  /** The day on the calendar of the device, `YYYY-MM-DD`. */
  day: string;
  items: T[];
}

/** The local calendar day of a moment, `YYYY-MM-DD`. */
const dayOf = (moment: string): string => {
  const date = new Date(moment);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

/** Groups a list in the order of time (S18, S35) by the local day of `momentOf`, an ISO timestamp. */
export function byDay<T>(items: readonly T[], momentOf: (item: T) => string): DayGroup<T>[] {
  const days: DayGroup<T>[] = [];
  for (const item of items) {
    const day = dayOf(momentOf(item));
    const last = days.at(-1);
    if (last?.day === day) last.items.push(item);
    else days.push({ day, items: [item] });
  }
  return days;
}
