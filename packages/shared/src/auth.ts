import type { HouseholdMembership } from './household-permissions.js';
import type { NotificationPreferences } from './notifications.js';
import type { PageViews, PageViewsUpdate } from './page-views.js';

/** How new accounts may be created (ADR 0010); stored in `instance_settings`. */
export const REGISTRATION_MODES = ['open', 'invite', 'closed'] as const;
export type RegistrationMode = (typeof REGISTRATION_MODES)[number];

/**
 * Whether accounts that sign in with a password need a second factor (ADR 0024); set by
 * `AUTH_LOCAL_MFA`.
 */
export const LOCAL_MFA_POLICIES = ['optional', 'required'] as const;
export type LocalMfaPolicy = (typeof LOCAL_MFA_POLICIES)[number];

/** Languages of the app; `user_preferences.language_code`, API field `language`. */
export const LANGUAGES = ['de', 'en'] as const;
export type Language = (typeof LANGUAGES)[number];

/** Appearance (E3, ADR 0003): `user_preferences.theme`, `accent` and `palette`. */
export const THEMES = ['system', 'light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];
/** Pane's accents. */
export const ACCENTS = ['petrol', 'blue', 'violet', 'berry'] as const;
export type Accent = (typeof ACCENTS)[number];
/** Pane's chart palettes (`PnPalette`). */
export const PALETTES = ['standard', 'soft'] as const;
export type Palette = (typeof PALETTES)[number];
export type HouseholdRole = 'admin' | 'member';

/** Response of `GET /api/config`: what the app needs before anyone signs in. */
export interface ConfigResponse {
  /** True while no user exists: every page leads to the instance setup (A00). */
  setupRequired: boolean;
  registrationMode: RegistrationMode;
  /** True when SMTP is configured (ADR 0001). */
  mailEnabled: boolean;
  /** Whether accounts with a password need a second factor (ADR 0024). */
  localMfa: LocalMfaPolicy;
  /** True when the keys for Web Push are configured (ADR 0031). */
  pushEnabled: boolean;
  /** The `applicationServerKey` for `PushManager.subscribe()`, base64url; `null` without Web Push. */
  vapidPublicKey: string | null;
}

/** Response of `GET /api/auth/csrf`: the synchronizer token for `X-CSRF-Token` (ADR 0012). */
export interface CsrfResponse {
  csrfToken: string;
}

/** Body of `POST /api/setup` (A00). */
export interface SetupRequest {
  name: string;
  email: string;
  password: string;
  /** The language used on the setup page; saved to the account. */
  language: Language;
}

/**
 * Body of `POST /api/auth/register` (A02, A05). Allowed in registration mode `open`, or in `invite`
 * mode with the token of an app invitation (ADR 0010).
 */
export interface RegisterRequest {
  /** Display name, not a login. */
  name: string;
  email: string;
  password: string;
  /** The language used before sign-up; saved to the account. */
  language: Language;
  /** The token of the invitation link (`/invitation#token=…`), if the sign-up comes from one. */
  invitationToken?: string;
}

/** What an invitation link invites to: an account (`app`) or a household (households slice). */
export type InvitationKind = 'app' | 'household';

/** Body of `POST /api/invitations/preview` (A05). */
export interface InvitationPreviewRequest {
  token: string;
}

/** Response of `POST /api/invitations/preview`; never contains the invited address. */
export interface InvitationPreviewResponse {
  kind: InvitationKind;
  /** ISO 8601 timestamp (UTC). */
  expiresAt: string;
  /** True if only the invited e-mail address can use it. */
  boundToEmail: boolean;
  /** True if a signed-out visitor may create an account with it. */
  signupAllowed: boolean;
  /** What a household invitation offers; `null` for an app invitation. */
  household: InvitationHouseholdPreview | null;
}

/** The household an invitation leads into (A05). */
export interface InvitationHouseholdPreview {
  name: string;
  /** Display name of the inviting admin; `null` after their account was deleted. */
  inviterName: string | null;
  /** The permission the invitee gets. */
  canEdit: boolean;
}

/** Body of `POST /api/invitations/accept`: a signed-in user joins a household (A05). */
export interface InvitationAcceptRequest {
  token: string;
}

/** Body of `POST /api/auth/password/forgot` (A04, only with SMTP): the account's e-mail address. */
export interface PasswordForgotRequest {
  email: string;
}

/** Body of `POST /api/auth/password/reset` (A04): the token of the reset link and the new password. */
export interface PasswordResetRequest {
  token: string;
  password: string;
}

/** Body of `POST /api/auth/login` (A03). */
export interface LoginRequest {
  email: string;
  password: string;
}

/**
 * What a right password led to (ADR 0024). Only `signedIn` is a signed-in session; after the other
 * two the browser is still signed out and only the MFA endpoints answer it.
 */
export const SIGN_IN_STATUSES = ['signedIn', 'mfaRequired', 'mfaEnrolmentRequired'] as const;
export type SignInStatus = (typeof SIGN_IN_STATUSES)[number];

/** Response of `POST /api/auth/login`, `POST /api/auth/register` and `POST /api/setup`. */
export interface SignInResponse {
  status: SignInStatus;
}

/** Response of `GET /api/auth/me`. */
export interface MeResponse {
  user: {
    id: string;
    name: string;
    email: string;
    isInstanceAdmin: boolean;
  };
  preferences: {
    theme: Theme;
    accent: Accent;
    palette: Palette;
    /** `null` until chosen: the device language applies. */
    language: Language | null;
  };
  /** Households the user is a member of; the private household first. */
  households: MeHousehold[];
  /** The household the app opens first; `null` only if the user has none. */
  activeHouseholdId: string | null;
  /** The user's membership in the active household; `null` exactly when there is none. */
  activeMembership: ActiveMembership | null;
}

/**
 * The facts `householdPermission()` decides with, for the active household (ADR 0011). The web app
 * knows with them at its start which areas and actions the user has.
 */
export interface ActiveMembership extends HouseholdMembership {
  householdId: string;
}

export interface MeHousehold {
  id: string;
  /** `null` for the untouched private household: the client shows its translated name. */
  name: string | null;
  isPrivate: boolean;
  role: HouseholdRole;
  canEdit: boolean;
  /** As in `HouseholdSummary`: the app needs today before it has read the households. */
  timeZone: string;
}

/** Body of `PUT /api/auth/password` (B25). */
export interface PasswordChangeRequest {
  currentPassword: string;
  newPassword: string;
}

/** What a sensitive action asks the signed-in user for again (ADR 0030). */
export interface IdentityProofRequest {
  currentPassword: string;
  /** Only with a second factor, and then needed: a code of the app or a recovery code. */
  code?: string;
}

/** Body of `POST /api/auth/account/deletion` (B26). */
export type AccountDeletionRequest = IdentityProofRequest;

/** One entry of `GET /api/me/sessions` (S15); the current session first. */
export interface SessionInfo {
  /** Random id for `DELETE /api/me/sessions/:publicId`; never the internal session id. */
  publicId: string;
  /** ISO 8601. */
  createdAt: string;
  /** ISO 8601; updated at most once a minute. */
  lastSeenAt: string;
  /** The browser's `User-Agent`, shortened to 200 characters; `null` if it sent none. */
  userAgent: string | null;
  current: boolean;
}

/** Response of `GET` and `PATCH /api/me/preferences` (S16, B17). */
export interface PreferencesResponse {
  /** The household the app opens first; `null` only if the user has none. */
  activeHouseholdId: string | null;
  theme: Theme;
  accent: Accent;
  palette: Palette;
  /** `null` until chosen: the device language applies. */
  language: Language | null;
  /** Every key, with the default where the user chose nothing (S19, ADR 0026). */
  notifications: NotificationPreferences;
  /**
   * The visible sections (B23) by household id: every household the user is a member of, with the
   * defaults where the user chose nothing.
   */
  pageViews: Record<string, PageViews>;
}

/** Body of `PATCH /api/me/preferences`: only the fields to change. */
export interface PreferencesUpdateRequest {
  activeHouseholdId?: string;
  theme?: Theme;
  accent?: Accent;
  palette?: Palette;
  language?: Language;
  /** Only the keys to change; a setting with a lead time is sent whole (`on` and `lead`). */
  notifications?: Partial<NotificationPreferences>;
  /** By household id, only what changes: other households, pages and sections stay as they are. */
  pageViews?: Record<string, PageViewsUpdate>;
}

/** Body of `PATCH /api/me` (S15): the display name; username, photo and e-mail come later. */
export interface ProfileUpdateRequest {
  name: string;
}

/** Response of `PATCH /api/me`: the user as in `GET /api/auth/me`. */
export type MeUser = MeResponse['user'];
