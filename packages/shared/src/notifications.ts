import type { HouseholdRole } from './auth.js';
import type { BankKey } from './banks.js';
import {
  type HouseholdAction,
  type HouseholdMembership,
  canPerform,
} from './household-permissions.js';

/** The kinds of in-app notifications the API makes so far (ADR 0026). */
export const NOTIFICATION_KINDS = [
  'rateReminder',
  'rateExecuted',
  'goalDue',
  'goalReached',
  'accountAttention',
  'householdActivity',
  'exemption80',
  'admin',
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/**
 * The kinds about something in a household, for its members. `admin` is about the account itself: it
 * has no household, needs no right and cannot be turned off (ADR 0026, ADR 0030).
 */
export type HouseholdNotificationKind = Exclude<NotificationKind, 'admin'>;

/**
 * What an `admin` notification tells (ADR 0030): what the administrator of the instance did with the
 * account, or that the user got or lost this role.
 */
export const ADMIN_NOTIFICATION_EVENTS = [
  'passwordLinkCreated',
  'secondFactorReset',
  'roleReceived',
  'roleLost',
] as const;
export type AdminNotificationEvent = (typeof ADMIN_NOTIFICATION_EVENTS)[number];

/**
 * What a `householdActivity` notification tells about a member (ADR 0026): they joined, left or
 * were removed, or their role or “Can edit” changed. Memberships only, no bookings.
 */
export const HOUSEHOLD_ACTIVITY_CHANGES = ['joined', 'left', 'removed', 'role', 'canEdit'] as const;
export type HouseholdActivityChange = (typeof HOUSEHOLD_ACTIVITY_CHANGES)[number];

/** How many days before a date a reminder comes (S19). */
export const NOTIFICATION_LEADS = [1, 3, 7] as const;
export type NotificationLead = (typeof NOTIFICATION_LEADS)[number];

/** What a Web Push notification shows on the lock screen (S19); not used by the API yet. */
export const LOCK_SCREEN_MODES = ['full', 'noAmounts', 'minimal'] as const;
export type LockScreenMode = (typeof LOCK_SCREEN_MODES)[number];

/** At most this many notifications are kept per user; older ones are deleted. */
export const NOTIFICATIONS_KEPT = 80;

/** A notification that comes some days before a date. */
export interface LeadSetting {
  on: boolean;
  lead: NotificationLead;
}

/** `user_preferences.notifications` with every key (S19). */
export interface NotificationPreferences {
  rateReminder: LeadSetting;
  rateExecuted: boolean;
  goalDue: LeadSetting;
  goalReached: boolean;
  accountAttention: boolean;
  householdActivity: boolean;
  exemption80: boolean;
  lockScreen: LockScreenMode;
}

/** The keys that hold a switch and a lead time. */
export const LEAD_SETTING_KEYS = ['rateReminder', 'goalDue'] as const;
/** The keys that hold a plain switch. */
export const SWITCH_SETTING_KEYS = [
  'rateExecuted',
  'goalReached',
  'accountAttention',
  'householdActivity',
  'exemption80',
] as const;

/** What applies while a key is not stored (ADR 0026). */
export const DEFAULT_NOTIFICATION_PREFERENCES: Readonly<NotificationPreferences> = Object.freeze({
  rateReminder: Object.freeze({ on: true, lead: 1 }),
  rateExecuted: true,
  goalDue: Object.freeze({ on: true, lead: 7 }),
  goalReached: true,
  accountAttention: true,
  householdActivity: true,
  exemption80: true,
  lockScreen: 'noAmounts',
}) as NotificationPreferences;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isLeadSetting = (value: unknown): value is LeadSetting =>
  isRecord(value) &&
  typeof value['on'] === 'boolean' &&
  (NOTIFICATION_LEADS as readonly unknown[]).includes(value['lead']);

/**
 * The settings with the default for every key that is missing or does not fit; unknown keys are
 * dropped. Reads what is stored in `user_preferences.notifications`, so a value written by an older
 * version never breaks a reader.
 */
export function notificationPreferences(stored: unknown): NotificationPreferences {
  const source = isRecord(stored) ? stored : {};
  const result = {
    ...DEFAULT_NOTIFICATION_PREFERENCES,
    rateReminder: { ...DEFAULT_NOTIFICATION_PREFERENCES.rateReminder },
    goalDue: { ...DEFAULT_NOTIFICATION_PREFERENCES.goalDue },
  };
  for (const key of LEAD_SETTING_KEYS) {
    const value = source[key];
    if (isLeadSetting(value)) result[key] = { on: value.on, lead: value.lead };
  }
  for (const key of SWITCH_SETTING_KEYS) {
    const value = source[key];
    if (typeof value === 'boolean') result[key] = value;
  }
  const lockScreen = source['lockScreen'];
  if ((LOCK_SCREEN_MODES as readonly unknown[]).includes(lockScreen)) {
    result.lockScreen = lockScreen as LockScreenMode;
  }
  return result;
}

/** Whether the user wants notifications of this kind. */
export function isNotificationOn(
  preferences: NotificationPreferences,
  kind: HouseholdNotificationKind,
): boolean {
  const setting = preferences[kind];
  return typeof setting === 'boolean' ? setting : setting.on;
}

/**
 * What a member must be allowed to read to get or see a notification of a kind (ADR 0011, ADR 0026):
 * the goals for goals, the goals and the savings rates for savings rates, the accounts for “Check
 * balance”, the tax exemption for `exemption80`, and for the household activity only the membership
 * (every member reads the members).
 */
export const NOTIFICATION_READ_ACTIONS: Readonly<
  Record<HouseholdNotificationKind, readonly HouseholdAction[]>
> = {
  rateReminder: ['goals.read', 'rates.read'],
  rateExecuted: ['goals.read', 'rates.read'],
  goalDue: ['goals.read'],
  goalReached: ['goals.read'],
  accountAttention: ['accounts.read'],
  householdActivity: ['members.read'],
  exemption80: ['exemption.read'],
};

/** Whether a member may see a notification of this kind of the household, now. */
export function canSeeNotification(
  membership: HouseholdMembership,
  kind: HouseholdNotificationKind,
): boolean {
  return NOTIFICATION_READ_ACTIONS[kind].every((action) => canPerform(membership, action));
}

/**
 * The values a text is rendered with, as they were when the notification was made (names are not
 * updated later). Which kind has which:
 *
 * - `rateReminder`: `goalName`, `amountCents`, `date` (the date of the deposit)
 * - `rateExecuted`: `goalName`, `amountCents`, `date` (the date of the last booking); when one run
 *   booked more than one deposit of the rate (a catch-up) also `count` and `totalCents`
 * - `goalDue`: `goalName`, `date` (the due date), `missingCents` (target minus saved)
 * - `goalReached`: `goalName`, `amountCents` (the target)
 * - `accountAttention`: `accountName`, `date` (the day the balance was last set, in the household)
 * - `householdActivity`: `change`, `memberName` (the member it is about; missing once their
 *   account is deleted, “Deleted user”), and the new value: `role` for `role`, `canEdit` for
 *   `canEdit`
 * - `exemption80`: `taxYear`, `bankKey` or `bankName` (the order's bank), `personNames` (the one
 *   or two persons of the holder; the user's own person with the account's name) and `percent`
 *   (used, rounded down)
 * - `admin`: `event`, and never who the administrator is
 */
export interface NotificationParams {
  goalName?: string;
  accountName?: string;
  amountCents?: number;
  missingCents?: number;
  /** `YYYY-MM-DD`. */
  date?: string;
  /** rateExecuted: how many deposits one run booked, when more than one (a catch-up). */
  count?: number;
  /** rateExecuted: their sum, when more than one. */
  totalCents?: number;
  /** householdActivity: what happened to the member. */
  change?: HouseholdActivityChange;
  /** householdActivity: the member's display name when it happened; missing for a deleted user. */
  memberName?: string;
  /** householdActivity `role`: the new role. */
  role?: HouseholdRole;
  /** householdActivity `canEdit`: the new value of “Can edit”. */
  canEdit?: boolean;
  /** exemption80: the tax year of the order's year. */
  taxYear?: number;
  /** exemption80: the order's bank of the catalogue … */
  bankKey?: BankKey;
  /** exemption80: … or its own bank. */
  bankName?: string;
  /** exemption80: the names of the holder's one or two persons. */
  personNames?: string[];
  /** exemption80: how much of the order is used, in whole percent rounded down. */
  percent?: number;
  /** admin: what the administrator of the instance did, or how the role moved. */
  event?: AdminNotificationEvent;
}

/**
 * Where the notification leads, in its household: `{ goalId }`, `{ accountId }`, or for the
 * household activity the household page (S13) with `{ memberId }`, the member it is about (missing
 * once their account is deleted), or the exemption order (S10) with `{ orderId }`. Empty for
 * `admin`, which leads into no household.
 */
export interface NotificationTarget {
  goalId?: string;
  accountId?: string;
  memberId?: string;
  orderId?: string;
}

/** One notification of the signed-in user (S18). */
export interface NotificationInfo {
  id: string;
  /** `null` exactly for the kind `admin`. */
  householdId: string | null;
  kind: NotificationKind;
  params: NotificationParams;
  target: NotificationTarget;
  /** ISO 8601. */
  createdAt: string;
  /** ISO 8601; `null` while unread. */
  readAt: string | null;
}

/** Answer of `GET /api/notifications`: newest first, of every household of the user. */
export interface NotificationListResponse {
  items: NotificationInfo[];
  unreadCount: number;
}

/** Body of `PATCH /api/notifications/:id`: marking as read is the only change. */
export interface NotificationUpdateRequest {
  read: true;
}
