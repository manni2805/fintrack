import { describe, expect, it } from 'vitest';
import { AUDIT_ACTIONS, type AuditAction } from '../../audit/audit.service.js';
import { LOGGED_ACTIONS } from './logged-actions.js';

const OWN_ACCOUNT = 'what somebody does with their own account';
const HOUSEHOLD = 'would show who shares a household';
const EXEMPTION = 'would show who uses the tax exemption';
const NO_LABEL = 'has no label in the design (S35)';

/** Every other event FinTrack records, and why the administrator does not see it (ADR 0030). */
const LEFT_OUT: Partial<Record<AuditAction, string>> = {
  'auth.signIn.mfaRequired': 'half a sign-in; its end is shown',
  'auth.mfa.enrolled': OWN_ACCOUNT,
  'auth.mfa.recoveryCodeUsed': OWN_ACCOUNT,
  'auth.mfa.recoveryCodesRegenerated': OWN_ACCOUNT,
  'auth.mfa.authenticatorReplaced': OWN_ACCOUNT,
  'auth.mfa.turnedOff': OWN_ACCOUNT,
  'auth.signOut': OWN_ACCOUNT,
  'auth.password.rehashed': 'something FinTrack does by itself',
  'auth.password.resetRequested': OWN_ACCOUNT,
  'auth.password.reset': OWN_ACCOUNT,
  'auth.password.changed': OWN_ACCOUNT,
  'auth.password.changeFailed': OWN_ACCOUNT,
  'auth.account.deletionFailed': OWN_ACCOUNT,
  'auth.session.endedOthers': OWN_ACCOUNT,
  'household.created': HOUSEHOLD,
  'household.updated': HOUSEHOLD,
  'household.dissolved': HOUSEHOLD,
  'household.member.updated': HOUSEHOLD,
  'household.member.left': HOUSEHOLD,
  'household.member.removed': HOUSEHOLD,
  'invitation.household.created': HOUSEHOLD,
  'invitation.household.renewed': HOUSEHOLD,
  'invitation.household.mailFailed': HOUSEHOLD,
  'invitation.household.revoked': HOUSEHOLD,
  'invitation.household.accepted': HOUSEHOLD,
  'exemption.shared': EXEMPTION,
  'exemption.unshared': EXEMPTION,
  'bookings.exported': 'would show who uses the bookings of which household',
  'admin.proof.failed': NO_LABEL,
  'rateLimit.exceeded': NO_LABEL,
};

describe('the events the administrator sees (ADR 0030, S35)', () => {
  it.each(AUDIT_ACTIONS)('is decided for %s: shown, or left out with a reason', (action) => {
    expect([action in LOGGED_ACTIONS, action in LEFT_OUT].filter(Boolean)).toHaveLength(1);
  });

  it('has each one in its group', () => {
    const groups: Record<string, string[]> = {};
    for (const [action, { group }] of Object.entries(LOGGED_ACTIONS)) {
      (groups[group] ??= []).push(action);
    }
    expect(groups).toEqual({
      signIn: ['auth.signIn.succeeded'],
      failed: ['auth.signIn.failed', 'auth.mfa.failed'],
      signUp: ['auth.signUp', 'setup.completed'],
      administration: [
        'auth.account.deleted',
        'admin.user.deactivated',
        'admin.user.activated',
        'auth.password.resetLinkCreated',
        'auth.mfa.reset',
        'auth.session.ended',
        'admin.registration.updated',
        'invitation.app.created',
        'invitation.app.revoked',
        'admin.role.transferred',
        'admin.mail.tested',
      ],
    });
  });
});
