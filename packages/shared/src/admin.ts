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

/** One user (S32): what the list has, and what is only asked for one. */
export interface AdminUserInfo extends AdminUserSummary {
  /** `null` for an account without a password. */
  signInMethod: 'password' | null;
  /** Signed in now, on how many devices. */
  sessionCount: number;
  /** With the private one. */
  householdCount: number;
}
