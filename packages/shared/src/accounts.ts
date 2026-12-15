import { MAX_AMOUNT_CENTS } from './amounts.js';
import type { BankKey } from './banks.js';

/**
 * What kind of account it is (data model: account.type). The values are stored in the database and
 * translated by the web app.
 */
export const ACCOUNT_TYPES = ['checking', 'savings', 'depot', 'cash', 'other'] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

/** At most 60 characters, for the name of an account and of a bank that is not in the catalogue. */
export const ACCOUNT_NAME_MAX_LENGTH = 60;
export const BANK_NAME_MAX_LENGTH = 60;

/** A household has at most this many accounts (`409 ACCOUNT_LIMIT_REACHED`). */
export const ACCOUNTS_PER_HOUSEHOLD = 100;

/** A balance is between −€999,999,999.99 and €999,999,999.99; an account can be overdrawn. */
export const MAX_BALANCE_CENTS = MAX_AMOUNT_CENTS;
export const MIN_BALANCE_CENTS = -MAX_BALANCE_CENTS;

/**
 * Field error code on `name`: the household already has an account with this name (B09; compared
 * without regard to case).
 */
export const ACCOUNT_NAME_TAKEN = 'ACCOUNT_NAME_TAKEN';

/**
 * Field error code on `bankName`: an account has a bank of the catalogue or an own bank, not both.
 * To change from one to the other, send both fields and set one to `null`.
 */
export const BANK_KEY_AND_NAME = 'BANK_KEY_AND_NAME';

/** An account of a household as every endpoint answers it (S06, S07). */
export interface AccountInfo {
  id: string;
  householdId: string;
  name: string;
  type: AccountType;
  /** A bank of the catalogue (`BANKS`), or `null`. Never set together with `bankName`. */
  bankKey: BankKey | null;
  /** The name of a bank that is not in the catalogue, or `null`. */
  bankName: string | null;
  balanceCents: number;
  /** When a user last set or confirmed the balance. ISO 8601. */
  balanceUpdatedAt: string;
  /** The last “Ignore” of “Check balance” since then, or `null`. ISO 8601. */
  attentionIgnoredAt: string | null;
  /**
   * The signed-in user owns the account, for `canPerform(…, { ownsAccount })`. The response never
   * says who the owner is.
   */
  ownedByMe: boolean;
  /** ISO 8601. */
  createdAt: string;
}

/** Body of `POST /api/households/:hid/accounts` (B09). */
export interface AccountCreateRequest {
  /** A UUID v7 created on the device (ADR 0017); the same request can be repeated safely. */
  id: string;
  /** 1–60 characters, trimmed; unique in the household without regard to case. */
  name: string;
  type: AccountType;
  bankKey?: BankKey | null;
  /** 1–60 characters, trimmed. */
  bankName?: string | null;
  /** Default 0. */
  balanceCents?: number;
}

/**
 * Body of `PATCH /api/accounts/:id` (B09): only the fields to change. The balance has its own
 * endpoint, because other people may set it and it has its own time.
 */
export interface AccountUpdateRequest {
  name?: string;
  type?: AccountType;
  bankKey?: BankKey | null;
  bankName?: string | null;
}

/** Body of `PUT /api/accounts/:id/balance` (B10). */
export interface AccountBalanceRequest {
  balanceCents: number;
}
