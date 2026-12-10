/** How new accounts may be created (ADR 0010); stored in `instance_settings`. */
export const REGISTRATION_MODES = ['open', 'invite', 'closed'] as const;
export type RegistrationMode = (typeof REGISTRATION_MODES)[number];

/** Languages of the app; `user_preferences.language_code`, API field `language`. */
export const LANGUAGES = ['de', 'en'] as const;
export type Language = (typeof LANGUAGES)[number];

export type Theme = 'system' | 'light' | 'dark';
export type Accent = 'petrol' | 'blue' | 'violet' | 'berry';
export type Palette = 'standard' | 'soft';
export type HouseholdRole = 'admin' | 'member';

/** Response of `GET /api/config`: what the app needs before anyone signs in. */
export interface ConfigResponse {
  /** True while no user exists: every page leads to the instance setup (A00). */
  setupRequired: boolean;
  registrationMode: RegistrationMode;
  /** True when SMTP is configured (ADR 0001). */
  mailEnabled: boolean;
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

/** Body of `POST /api/auth/login` (A03). */
export interface LoginRequest {
  email: string;
  password: string;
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
}

export interface MeHousehold {
  id: string;
  /** `null` for the untouched private household: the client shows its translated name. */
  name: string | null;
  isPrivate: boolean;
  role: HouseholdRole;
  canEdit: boolean;
}
