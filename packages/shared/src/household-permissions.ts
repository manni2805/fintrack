import type { HouseholdRole } from './auth.js';

/**
 * The household permission matrix of ADR 0011, implemented once for the API guard and the web app.
 * The API answers a `hide` decision with 404 NOT_FOUND (the area does not exist for the user) and
 * a `forbid` decision with 403 FORBIDDEN (visible, but not permitted); the web app hides both.
 * State rules that need more than one membership – "the last admin cannot leave or be demoted" –
 * are checked by the API service, not here.
 */

/** Areas a shared household can share with its members (`household.share_*`). */
export const SHARED_AREAS = ['goals', 'rates', 'balances', 'exemption'] as const;
export type SharedArea = (typeof SHARED_AREAS)[number];

/** The sharing switches of a household; always all on in the private household. */
export interface HouseholdSharing {
  shareGoals: boolean;
  shareRates: boolean;
  shareBalances: boolean;
  shareExemption: boolean;
}

/** What the policy needs to know about the user's membership in one household. */
export interface HouseholdMembership extends HouseholdSharing {
  isPrivate: boolean;
  role: HouseholdRole;
  canEdit: boolean;
}

/** Everything a member can try in a household. Goals include their bookings and cycles. */
export const HOUSEHOLD_ACTIONS = [
  'household.read',
  'household.rename',
  'household.changeSharing',
  'household.dissolve',
  'household.leave',
  'members.read',
  'members.update',
  'members.remove',
  'invitations.manage',
  'bankLogos.manage',
  'goals.read',
  'goals.write',
  'rates.read',
  'rates.write',
  'accounts.read',
  'accounts.create',
  /** Change the account itself (name, bank, type) or delete it. */
  'accounts.update',
  /** Set a balance or "Ignore" the balance check. */
  'balances.set',
  /** Read the exemption data of the household or shared into it. */
  'exemption.read',
  /** Write exemption data: only in the owning private household (ADR 0011, exception). */
  'exemption.write',
  /** Share a holder of the own private household into this shared one, or take it back (B33). */
  'exemption.share',
] as const;
export type HouseholdAction = (typeof HOUSEHOLD_ACTIONS)[number];

/** `allow`; `forbid`: visible but not permitted (403); `hide`: not visible at all (404). */
export type PermissionDecision = 'allow' | 'forbid' | 'hide';

/** Facts about the record an action is about. */
export interface PermissionContext {
  /** The user owns the account the action is about (accounts and balances only). */
  ownsAccount?: boolean;
}

const switchOf: Record<SharedArea, keyof HouseholdSharing> = {
  goals: 'shareGoals',
  rates: 'shareRates',
  balances: 'shareBalances',
  exemption: 'shareExemption',
};

/**
 * Whether the area exists for the member: a switch that is off hides it from non-admins, and
 * `shareExemption` off hides shared exemption data from admins too.
 */
export function isAreaVisible(membership: HouseholdMembership, area: SharedArea): boolean {
  if (area === 'exemption') return membership.shareExemption;
  return membership.role === 'admin' || membership[switchOf[area]];
}

const allowIf = (condition: boolean): PermissionDecision => (condition ? 'allow' : 'forbid');

/** The decision of ADR 0011 for one action of one member. */
export function householdPermission(
  membership: HouseholdMembership,
  action: HouseholdAction,
  context: PermissionContext = {},
): PermissionDecision {
  const isAdmin = membership.role === 'admin';
  const editor = isAdmin || membership.canEdit;
  const owner = context.ownsAccount === true;
  // Inside a shared area: hidden while the area is switched off for this member.
  const inArea = (area: SharedArea, allowed: boolean): PermissionDecision =>
    isAreaVisible(membership, area) ? allowIf(allowed) : 'hide';

  switch (action) {
    case 'household.read':
    case 'members.read':
      return 'allow';
    case 'household.rename':
    case 'bankLogos.manage':
      return allowIf(isAdmin);
    // The private household cannot be shared, dissolved or left and has no other members.
    case 'household.changeSharing':
    case 'household.dissolve':
    case 'members.update':
    case 'members.remove':
    case 'invitations.manage':
      return allowIf(isAdmin && !membership.isPrivate);
    case 'household.leave':
      return allowIf(!membership.isPrivate);
    case 'goals.read':
      return inArea('goals', true);
    case 'goals.write':
      return inArea('goals', editor);
    case 'rates.read':
      return inArea('rates', true);
    case 'rates.write':
      return inArea('rates', editor);
    case 'accounts.read':
      return inArea('balances', true);
    case 'accounts.create':
      return inArea('balances', editor);
    case 'accounts.update':
      return inArea('balances', isAdmin || owner);
    case 'balances.set':
      return inArea('balances', editor || owner);
    case 'exemption.read':
      return inArea('exemption', true);
    case 'exemption.write':
      // Reached through any other household, a write does not exist (404, ADR 0011).
      return membership.isPrivate && isAdmin ? 'allow' : 'hide';
    case 'exemption.share':
      // Every member with their own holders, also while the household's switch is off (B33). Whose
      // holder it is, is checked by the API service.
      return membership.isPrivate ? 'hide' : 'allow';
  }
}

/** True if the member may do it; the web app shows an action only then. */
export function canPerform(
  membership: HouseholdMembership,
  action: HouseholdAction,
  context: PermissionContext = {},
): boolean {
  return householdPermission(membership, action, context) === 'allow';
}
