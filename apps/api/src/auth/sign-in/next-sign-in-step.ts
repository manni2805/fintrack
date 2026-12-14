import type { LocalMfaPolicy, SignInStatus } from '@fintrack/shared';
import type { AuthMethod } from '../../identity/user-session.entity.js';

/**
 * Which ways to sign in need FinTrack's own second factor. An identity provider checks its own
 * one, so the OpenID Connect slice adds `oidc: false`; without an entry it does not compile.
 */
const CHECKS_SECOND_FACTOR: Readonly<Record<AuthMethod, boolean>> = { password: true };

/** What a user who proved who they are with `method` still has to do (ADR 0024). */
export function nextSignInStep(
  method: AuthMethod,
  user: { hasFactor: boolean },
  policy: LocalMfaPolicy,
): SignInStatus {
  if (!CHECKS_SECOND_FACTOR[method]) return 'signedIn';
  if (user.hasFactor) return 'mfaRequired';
  return policy === 'required' ? 'mfaEnrolmentRequired' : 'signedIn';
}

/**
 * A session that started without the second factor that is required now: it is not valid, whenever
 * it started (ADR 0024).
 */
export function lacksSecondFactor(
  session: { authMethod: AuthMethod | null; mfaVerifiedAt: Date | null },
  policy: LocalMfaPolicy,
): boolean {
  const { authMethod, mfaVerifiedAt } = session;
  return (
    policy === 'required' &&
    mfaVerifiedAt === null &&
    authMethod !== null &&
    CHECKS_SECOND_FACTOR[authMethod]
  );
}
