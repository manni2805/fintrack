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
  /** An IANA name; decides which day is today in the household (`todayIn()`, ADR 0032). */
  timeZone: string;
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
 * cannot be changed in the private household; its name and its time zone can.
 */
export interface HouseholdUpdateRequest extends Partial<HouseholdSharing> {
  name?: string;
  /** The name of a time zone the server knows, else the field error `TIME_ZONE_UNKNOWN`. */
  timeZone?: string;
}

/** Body of `PATCH /api/households/:hid/members/:userId` (B22): only the fields to change. */
export interface MemberUpdateRequest {
  role?: HouseholdRole;
  canEdit?: boolean;
}

/**
 * Field error `email` when a request needs mail and the instance has no SMTP (ADR 0001):
 * `POST /api/households/:hid/invitations` with an address (the link invitation always works) and
 * `POST /api/auth/password/forgot`.
 */
export const MAIL_DISABLED = 'MAIL_DISABLED';

/** Derived status of a household invitation (data model): revoked → accepted → expired → pending. */
export const HOUSEHOLD_INVITATION_STATUSES = ['pending', 'accepted', 'expired', 'revoked'] as const;
export type HouseholdInvitationStatus = (typeof HOUSEHOLD_INVITATION_STATUSES)[number];

/** An invitation into a shared household as admins see it (B21); never contains the token. */
export interface HouseholdInvitationInfo {
  id: string;
  via: 'email' | 'link';
  /** The invited address of an e-mail invitation; `null` for a link. */
  email: string | null;
  status: HouseholdInvitationStatus;
  /** The permission the invitee gets on acceptance. */
  canEdit: boolean;
  createdAt: string;
  expiresAt: string;
  /** `null` after the inviting admin's account was deleted. */
  invitedByName: string | null;
}

/**
 * A created or renewed invitation: the only response that carries the link of a link invitation
 * (B20). An e-mail invitation's link is only mailed, so `link` is `null` for `via: 'email'` (B21).
 */
export interface CreatedHouseholdInvitation extends HouseholdInvitationInfo {
  link: string | null;
}

/** One page of `GET /api/households/:hid/invitations`, newest first. */
export interface HouseholdInvitationPage {
  items: HouseholdInvitationInfo[];
  total: number;
  page: number;
  pageSize: number;
  /**
   * Whether somebody without an account may create one with an invitation into a household
   * (ADR 0010), as in the preview (A05). If not, whoever runs FinTrack has to invite them first.
   */
  signupAllowed: boolean;
}

/** Body of `POST /api/households/:hid/invitations` (B20). */
export interface HouseholdInvitationCreateRequest {
  canEdit: boolean;
  /** Invite by e-mail (bound to it, mailed); only with SMTP, else the field error `MAIL_DISABLED`. */
  email?: string;
}
