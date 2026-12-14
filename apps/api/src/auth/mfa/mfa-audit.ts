import type { AuditAction, AuditEntry } from '../../audit/audit.service.js';
import type { CodeFailure } from './second-factor.service.js';

/** Where a password or code was refused. */
export type MfaStep = 'signIn' | 'enrolment' | 'recoveryCodes' | 'turnOff' | 'replacement';

type Meta = NonNullable<AuditEntry['meta']>;

/** A password or code for the second factor was refused. Nobody proved to be the user, so no actor. */
export const mfaFailed = (
  userId: string,
  ip: string,
  reason: CodeFailure | 'wrong_password',
  step: MfaStep,
): AuditEntry => ({
  action: 'auth.mfa.failed',
  target: { type: 'app_user', id: userId },
  meta: { ip, reason, step },
});

/** Something about the second factor of a user changed, or a recovery code was used. */
export const mfaChanged = (
  action: Extract<AuditAction, `auth.mfa.${string}`>,
  userId: string,
  meta: Meta,
): AuditEntry => ({
  action,
  actorUserId: userId,
  target: { type: 'app_user', id: userId },
  meta,
});
