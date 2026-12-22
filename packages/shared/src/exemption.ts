import type { BankKey } from './banks.js';
import { calendarDateIn } from './calendar-date.js';

/**
 * The tax exemption (E2, ADR 0002, ADR 0027): exemption orders (Freistellungsaufträge) of a person or
 * a couple, kept in the private household of the managing user.
 */

/** Whose calendar decides the current tax year: German tax law. */
export const EXEMPTION_TIME_ZONE = 'Europe/Berlin';

/** The first tax year FinTrack keeps: the saver's allowance (Sparer-Pauschbetrag) began in 2009. */
export const EXEMPTION_FIRST_TAX_YEAR = 2009;

/** From this month of the current year on, the next tax year can be chosen (ADR 0027, point 2). */
const NEXT_YEAR_FROM_MONTH = 10;

/** At most 60 characters, for the name of a person without an account (B32). */
export const PERSON_NAME_MAX_LENGTH = 60;

/** A household has at most this many persons, the user's own included (`409 PERSONS_LIMIT_REACHED`). */
export const PERSONS_PER_HOUSEHOLD = 20;

/** One person is assessed single, a couple jointly. Derived, never stored. */
export const EXEMPTION_ASSESSMENTS = ['single', 'joint'] as const;
export type ExemptionAssessment = (typeof EXEMPTION_ASSESSMENTS)[number];

/**
 * Field error code on `personIds`: a person that does not exist in the household. Another household's
 * persons look the same.
 */
export const PERSON_UNKNOWN = 'PERSON_UNKNOWN';

/**
 * The tax years that can be chosen at `now`: from 2009 to the current year, and the next year from
 * 1 October (Europe/Berlin) on. Others answer `422 EXEMPTION_TAX_YEAR_OUT_OF_RANGE`.
 */
export function exemptionTaxYears(now: Date): { min: number; max: number } {
  const [year, month] = calendarDateIn(EXEMPTION_TIME_ZONE, now).split('-').map(Number) as [
    number,
    number,
  ];
  return { min: EXEMPTION_FIRST_TAX_YEAR, max: month >= NEXT_YEAR_FROM_MONTH ? year + 1 : year };
}

/** True for a whole tax year that can be chosen at `now`. */
export function isExemptionTaxYear(taxYear: number, now: Date): boolean {
  const { min, max } = exemptionTaxYears(now);
  return Number.isInteger(taxYear) && taxYear >= min && taxYear <= max;
}

/** One person is single, two persons are joint. */
export function assessmentOf(personIds: readonly string[]): ExemptionAssessment {
  return personIds.length === 2 ? 'joint' : 'single';
}

/** The allowance from a tax year on, until a later row changes it (`exemption_allowance`). */
export interface ExemptionAllowanceInfo {
  taxYear: number;
  singleCents: number;
  jointCents: number;
}

/**
 * The allowance of a tax year: the latest row whose tax year is not after it, single or joint.
 * `undefined` before the first row.
 */
export function exemptionAllowanceCents(
  allowances: readonly ExemptionAllowanceInfo[],
  taxYear: number,
  assessment: ExemptionAssessment,
): number | undefined {
  const row = allowances
    .filter((allowance) => allowance.taxYear <= taxYear)
    .reduce<ExemptionAllowanceInfo | undefined>(
      (latest, allowance) =>
        latest === undefined || allowance.taxYear > latest.taxYear ? allowance : latest,
      undefined,
    );
  if (row === undefined) return undefined;
  return assessment === 'joint' ? row.jointCents : row.singleCents;
}

/** A person of the managing user's private household (S09, B15, B32). */
export interface PersonInfo {
  id: string;
  householdId: string;
  /**
   * The name; for a person with an app account (the user's own) the account's current name, which
   * is never stored with the person.
   */
  name: string;
  /** The person is linked to an app account: it cannot be renamed or deleted here. */
  hasAccount: boolean;
  /** ISO 8601. */
  createdAt: string;
}

/** Body of `POST /api/households/:hid/persons` (B32). */
export interface PersonCreateRequest {
  /** A UUID v7 created on the device (ADR 0017). */
  id: string;
  /** 1–60 characters, trimmed. */
  name: string;
}

/** Body of `PATCH /api/persons/:id` (B32). */
export interface PersonUpdateRequest {
  name: string;
}

/** A person as part of a holder. */
export interface ExemptionHolderPerson {
  id: string;
  name: string;
}

/** The holder of exemption years: one person (single) or a couple (joint). */
export interface ExemptionHolderInfo {
  id: string;
  householdId: string;
  assessment: ExemptionAssessment;
  /** One person, or two for a couple, in the order they were given when the holder was created. */
  persons: ExemptionHolderPerson[];
  /**
   * The name of the managing user, only for somebody who reads the holder through a shared household
   * (“View only. Shared by …”, S09). Missing for the managing user.
   */
  sharedByName?: string;
}

/** A shared household a holder is shared into (B33); its name and switch are in the households. */
export interface ExemptionShareInfo {
  householdId: string;
  /** ISO 8601. */
  createdAt: string;
}

/** An exemption order at one bank (B12, S10). */
export interface ExemptionOrderInfo {
  id: string;
  householdId: string;
  exemptionYearId: string;
  /** A bank of the catalogue; exactly one of `bankKey` and `bankName` is set. */
  bankKey: BankKey | null;
  bankName: string | null;
  amountCents: number;
  /** The sum of the order's active usages; never more than `amountCents`. */
  usedCents: number;
  /** ISO 8601; the order of the list. */
  createdAt: string;
}

/** An exemption year of a holder as the list answers it (S09). */
export interface ExemptionYearInfo {
  id: string;
  householdId: string;
  taxYear: number;
  holder: ExemptionHolderInfo;
  /** The allowance of the tax year for the holder's assessment (`exemption_allowance`). */
  allowanceCents: number;
  /** The sum of the year's orders; never more than `allowanceCents`. */
  distributedCents: number;
  /** The sum of the active usages of the year's orders. */
  usedCents: number;
  orderCount: number;
  /** The orders were taken over into the next tax year. */
  rolledOver: boolean;
  /** ISO 8601. */
  createdAt: string;
}

/** One exemption year with its orders in the order they were created (S09). */
export interface ExemptionYearDetail extends ExemptionYearInfo {
  orders: ExemptionOrderInfo[];
}

/** Body of `POST /api/households/:hid/exemption-years` (S09, B15). */
export interface ExemptionYearCreateRequest {
  /** A UUID v7 created on the device (ADR 0017). */
  id: string;
  taxYear: number;
  /** One person (single) or two different persons (joint) of the household. */
  personIds: string[];
}

/** Body of `PATCH /api/exemption-years/:id`: the assessment (B15). */
export interface ExemptionYearUpdateRequest {
  personIds: string[];
}

/** Body of `POST /api/exemption-years/:id/orders` (B12): exactly one of `bankKey` and `bankName`. */
export interface ExemptionOrderCreateRequest {
  /** A UUID v7 created on the device (ADR 0017). */
  id: string;
  bankKey?: BankKey | null;
  /** 1–60 characters, trimmed. */
  bankName?: string | null;
  /** More than 0; the orders of a year together at most its allowance. */
  amountCents: number;
}

/**
 * Body of `PATCH /api/exemption-orders/:id` (B12): only the fields to change. To switch between a
 * bank of the catalogue and an own one, send both fields, one of them `null`.
 */
export interface ExemptionOrderUpdateRequest {
  bankKey?: BankKey | null;
  bankName?: string | null;
  amountCents?: number;
}

/** At most 140 characters for the note of a usage, one line, counted in Unicode code points. */
export const EXEMPTION_USAGE_NOTE_MAX_LENGTH = 140;

/** “Undo” can restore a deleted usage for this long, like a booking (`409 RESTORE_WINDOW_ENDED`). */
export const EXEMPTION_USAGE_RESTORE_MINUTES = 10;

/** A filter of the list of usages takes at most this many values. */
export const EXEMPTION_USAGE_FILTER_MAX_VALUES = 100;

/**
 * Field error code on `usageDate`: the day is not in the tax year of the order's exemption year
 * (`params.taxYear`). A day after today in Europe/Berlin is `DATE_IN_FUTURE`.
 */
export const USAGE_DATE_OUTSIDE_TAX_YEAR = 'USAGE_DATE_OUTSIDE_TAX_YEAR';

/**
 * What is wrong with the day of a usage of an order of `taxYear` at `now`: a day of another tax
 * year, or one after today in Europe/Berlin; `null` if it fits. `usageDate` is `YYYY-MM-DD`.
 */
export function exemptionUsageDateError(
  usageDate: string,
  taxYear: number,
  now: Date,
): typeof USAGE_DATE_OUTSIDE_TAX_YEAR | 'DATE_IN_FUTURE' | null {
  if (usageDate.slice(0, 4) !== String(taxYear)) return USAGE_DATE_OUTSIDE_TAX_YEAR;
  if (usageDate > calendarDateIn(EXEMPTION_TIME_ZONE, now)) return 'DATE_IN_FUTURE';
  return null;
}

/**
 * A usage of an order: interest or dividends the bank offset against it (B13, B14, S10, S12). The
 * usages of an order together never exceed its amount.
 */
export interface ExemptionUsageInfo {
  id: string;
  householdId: string;
  orderId: string;
  amountCents: number;
  /** `YYYY-MM-DD`, in the tax year of the order's year. */
  usageDate: string;
  note: string | null;
  /**
   * The account the money came to, for information; `null` once that account is deleted, and always
   * for somebody who reads the usage through a shared household.
   */
  accountId: string | null;
  /** ISO 8601. */
  createdAt: string;
}

/** Answer of `GET /api/exemption-years/:id/usages` (S12): one page and the sum of all pages. */
export interface ExemptionUsagePage {
  items: ExemptionUsageInfo[];
  total: number;
  page: number;
  pageSize: number;
  /** The sum of every usage the filter matches, not only of this page (“5 usages · €541.80”). */
  sumCents: number;
}

/** Body of `POST /api/exemption-orders/:id/usages` (B13). */
export interface ExemptionUsageCreateRequest {
  /** A UUID v7 created on the device (ADR 0017). */
  id: string;
  /** More than 0; the usages of the order together at most its amount. */
  amountCents: number;
  /** `YYYY-MM-DD`: in the tax year of the order, not after today (Europe/Berlin). */
  usageDate: string;
  /** Up to 140 characters on one line, trimmed; blank is no note. */
  note?: string | null;
  /** An account of the same household. */
  accountId?: string | null;
}

/** Body of `PATCH /api/exemption-usages/:id` (B14): only the fields to change; `null` removes. */
export interface ExemptionUsageUpdateRequest {
  amountCents?: number;
  usageDate?: string;
  note?: string | null;
  accountId?: string | null;
}

/** From this share of an order on, the managing user gets `exemption80` (ADR 0026). */
export const EXEMPTION_NOTICE_PERCENT = 80;

/** How much of an order is used, in whole percent rounded down. */
export function exemptionUsedPercent(usedCents: number, amountCents: number): number {
  return Math.floor((usedCents * 100) / amountCents);
}

/** The used sum of an order and its amount at one moment. */
export interface ExemptionOrderUse {
  usedCents: number;
  amountCents: number;
}

const atNotice = ({ usedCents, amountCents }: ExemptionOrderUse) =>
  usedCents * 100 >= amountCents * EXEMPTION_NOTICE_PERCENT;

/**
 * Whether a change takes an order from below 80 % used to 80 % or more (integer math): a new,
 * changed or restored usage, or a lower amount. Staying at or above writes nothing; dropping below
 * and crossing again does.
 */
export function reachesExemptionNotice(
  before: ExemptionOrderUse,
  after: ExemptionOrderUse,
): boolean {
  return !atNotice(before) && atNotice(after);
}

/**
 * `GET /api/households/:hid/exemption-banks`: the banks of the catalogue that B12 offers first,
 * those of every account the user may see in any of their households. Only the keys, by key.
 */
export interface ExemptionBanksResponse {
  bankKeys: BankKey[];
}
