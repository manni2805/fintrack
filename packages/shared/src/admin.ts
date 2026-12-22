import type { LocalMfaPolicy, RegistrationMode } from './auth.js';
import type { MfaProofRequest } from './mfa.js';

/** A user in the administration of the instance (S31, ADR 0030). Nothing about their money. */
export interface AdminUserSummary {
  id: string;
  name: string;
  email: string;
  createdAt: string;
  /** The last completed sign-in, or `null` if FinTrack knows of none. */
  lastSignInAt: string | null;
  mfaEnabled: boolean;
  /** The one administrator of this instance. */
  isInstanceAdmin: boolean;
  /** The administrator keeps the account from being used. */
  deactivated: boolean;
}

/** Answer of `POST /api/admin/users/:userId/password-reset-link`; the only place with the link. */
export interface AdminPasswordLink {
  /** `APP_URL/reset-password#token=…`, works once. */
  link: string;
  /** ISO 8601, 24 hours from now. */
  expiresAt: string;
}

/** One user (S32): what the list has, and what is only asked for one. */
export interface AdminUserInfo extends AdminUserSummary {
  /** `null` for an account without a password. */
  signInMethod: 'password' | null;
  /** Signed in now, on how many devices. */
  sessionCount: number;
  /** With the private one. */
  householdCount: number;
}

/** Body of `POST /api/admin/transfer` (B38): who becomes the administrator, and the proof. */
export interface AdminTransferRequest extends MfaProofRequest {
  userId: string;
}

/** Who can create an account (S33, ADR 0010); `GET` and `PATCH /api/admin/registration`. */
export interface AdminRegistration {
  registrationMode: RegistrationMode;
  /** Whether an invitation to a household may create an account in `invite` and `closed` mode. */
  householdInviteSignup: boolean;
}

/** The mail server as the administrator sees it: never the user, nor whether there is a password. */
export interface AdminMailServer {
  /** `host:port` */
  server: string;
  /** The address FinTrack sends from. */
  sender: string;
}

/** Whether FinTrack is set up correctly (S34); answer of `GET /api/admin/status`. Only to look at. */
export interface AdminStatus {
  localMfa: LocalMfaPolicy;
  /** `null` if FinTrack sends no mail. */
  mail: AdminMailServer | null;
  /** The origin of the instance. */
  appUrl: string;
  /** The address of this request, as FinTrack sees it. */
  clientAddress: string;
  /** Then every request has this address: the reverse proxy is missing in `TRUSTED_PROXIES`. */
  clientAddressIsGateway: boolean;
  databaseSizeBytes: number;
  /** ISO 8601, the last run in which no savings rate failed; `null` before the first. */
  lastRatesRunAt: string | null;
}

export interface AdminUserCounts {
  /** Every account, the deactivated ones too. */
  total: number;
  deactivated: number;
}

/** What the status (S34) has a note about. */
export interface AdminOverviewNotes {
  /** `clientAddressIsGateway` of the status. */
  clientAddress: boolean;
  mailDisabled: boolean;
}

/** The start page of the administration (S30); answer of `GET /api/admin/overview`. */
export interface AdminOverview {
  users: AdminUserCounts;
  registrationMode: RegistrationMode;
  /** In every registration mode; the app decides when to show it. */
  openInvitations: number;
  notes: AdminOverviewNotes;
}

/** Only what changes. */
export type AdminRegistrationUpdateRequest = Partial<AdminRegistration>;

/** The longest note of an invitation, in characters (B35). */
export const APP_INVITATION_NOTE_MAX_LENGTH = 60;

/** An open invitation to this instance (S33, B36); never with its link. */
export interface AdminInvitation {
  id: string;
  note: string | null;
  /** The only address that can use it, or `null`. */
  email: string | null;
  createdAt: string;
  expiresAt: string;
}

/** Body of `POST /api/admin/invitations` (B35). */
export interface AdminInvitationCreateRequest {
  /** One line, trimmed; empty is none. */
  note?: string;
  email?: string;
}

/** Answer of `POST /api/admin/invitations`; the only place with the link. */
export interface CreatedAdminInvitation {
  id: string;
  /** `APP_URL/invitation#token=…`, for one account. */
  link: string;
  /** ISO 8601, 7 days from now. */
  expiresAt: string;
}

/** The filter “Event” of the log (S35); without one the log has all of them. */
export const ADMIN_LOG_GROUPS = ['signIn', 'failed', 'signUp', 'administration'] as const;
export type AdminLogGroup = (typeof ADMIN_LOG_GROUPS)[number];

/** Every event the log can have (S35, ADR 0030). The API decides which of them it shows, and when. */
export type AdminLogAction =
  | 'auth.signIn.succeeded'
  | 'auth.signIn.failed'
  | 'auth.mfa.failed'
  | 'auth.signUp'
  | 'setup.completed'
  | 'auth.account.deleted'
  | 'admin.user.deactivated'
  | 'admin.user.activated'
  | 'auth.password.resetLinkCreated'
  | 'auth.mfa.reset'
  | 'auth.session.ended'
  | 'admin.registration.updated'
  | 'invitation.app.created'
  | 'invitation.app.revoked'
  | 'admin.role.transferred'
  | 'admin.mail.tested';

/** An account in the log; `name` is `null` if it no longer exists. */
export interface AdminLogPerson {
  id: string;
  name: string | null;
}

/** What a change of the sign-up settings changed; only the fields that did. */
export interface AdminLogChanges {
  registrationMode?: { from: RegistrationMode; to: RegistrationMode };
  householdInviteSignup?: { from: boolean; to: boolean };
}

/** An event in the log of the administrator (S35, B37). */
export interface AdminLogEntry {
  id: string;
  occurredAt: string;
  action: AdminLogAction;
  /** The account the event is about, or `null`: about none, or not known any more. */
  subject: AdminLogPerson | null;
  /** Who did it, or `null`: the command line, nobody signed in, or an account that was deleted. */
  actor: AdminLogPerson | null;
  /** Where a link, an invitation or a reset came from, if that was recorded. */
  origin: 'cli' | 'admin' | null;
  ip: string | null;
  /** Only for `admin.registration.updated`. */
  changes: AdminLogChanges | null;
}

/** A page of `GET /api/admin/audit-events`, newest first. */
export interface AdminLogPage {
  items: AdminLogEntry[];
  /** The `cursor` of the next page; `null` at the end. */
  nextCursor: string | null;
}
