/** The total balance of the accounts of a household. */
export interface OverviewBalance {
  totalCents: number;
  accountCount: number;
  /** When the oldest balance was set (ISO 8601): how current the total is at worst; `null` without accounts. */
  oldestUpdatedAt: string | null;
}

/** What is saved in the current cycles of all savings goals. */
export interface OverviewSaved {
  totalCents: number;
  goalCount: number;
}

/** The deposits of one month. */
export interface OverviewPaidIn {
  /** `YYYY-MM`: the month of today in Europe/Berlin (ADR 0025). */
  month: string;
  /** The deposits with a booking date in this month, without taking off the withdrawals. */
  totalCents: number;
}

/**
 * Answer of `GET /api/households/:hid/overview` (S01): everything the start page shows. A part that
 * the household does not share with the member is `null`, never 0.
 */
export interface OverviewResponse {
  /** `null` for a member who cannot see the accounts. */
  balance: OverviewBalance | null;
  /** `null` for a member who cannot see the savings goals, as everything below. */
  saved: OverviewSaved | null;
  paidIn: OverviewPaidIn | null;
}
