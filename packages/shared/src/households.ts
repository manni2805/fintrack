import type { HouseholdRole } from './auth.js';
import type { HouseholdSharing } from './household-permissions.js';

/** At most 30 characters (data model: household.name). */
export const HOUSEHOLD_NAME_MAX_LENGTH = 30;

/**
 * Field error code on `name`: the user already has a household with this name (B18, B19;
 * compared without regard to case). An application check, not a database constraint.
 */
export const HOUSEHOLD_NAME_TAKEN = 'HOUSEHOLD_NAME_TAKEN';

/** One entry of `GET /api/households` (B17): a household of the user with their role. */
export interface HouseholdSummary {
  id: string;
  /** `null` for the untouched private household: the client shows its translated name. */
  name: string | null;
  isPrivate: boolean;
  role: HouseholdRole;
  canEdit: boolean;
  memberCount: number;
}

/** `GET /api/households/:hid` (S13): the household with its sharing switches. */
export interface HouseholdDetail extends HouseholdSummary, HouseholdSharing {
  /** ISO 8601. */
  createdAt: string;
}

/** Body of `POST /api/households` (B18). */
export interface HouseholdCreateRequest {
  /** 1–30 characters, trimmed. */
  name: string;
}

/** One entry of `GET /api/households/:hid/members` (S13, B22), in the order the members joined. */
export interface HouseholdMemberInfo {
  userId: string;
  /** Display name. */
  name: string;
  /** Only for admins of the household (B22); `null` for everyone else. */
  email: string | null;
  role: HouseholdRole;
  canEdit: boolean;
  /** ISO 8601. */
  joinedAt: string;
}

/**
 * Body of `PATCH /api/households/:hid` (B19, S13): only the fields to change. The sharing switches
 * cannot be changed in the private household.
 */
export interface HouseholdUpdateRequest extends Partial<HouseholdSharing> {
  name?: string;
}

/** Body of `PATCH /api/households/:hid/members/:userId` (B22): only the fields to change. */
export interface MemberUpdateRequest {
  role?: HouseholdRole;
  canEdit?: boolean;
}
