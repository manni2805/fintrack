import type { SignInStatus } from '@fintrack/shared';
import type { AuthMethod } from '../../identity/user-session.entity.js';

/**
 * Which ways to sign in need FinTrack's own second factor. An identity provider checks its own
 * one, so the OpenID Connect slice adds `oidc: false`; without an entry it does not compile.
 */
const CHECKS_SECOND_FACTOR: Readonly<Record<AuthMethod, boolean>> = { password: true };

/** What a user who proved who they are with `method` still has to do (ADR 0024). */
export function nextSignInStep(method: AuthMethod, user: { hasFactor: boolean }): SignInStatus {
  if (CHECKS_SECOND_FACTOR[method] && user.hasFactor) return 'mfaRequired';
  return 'signedIn';
}
