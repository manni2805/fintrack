import { type Signal, computed, inject } from '@angular/core';
import { SessionService } from '../../core/auth/session.service';

/** The text for the administrator, who can create the invitation to FinTrack. */
export const ADMIN_HINT = 'household.invite.accountAdmin';

/**
 * The text that tells a manager when an invitation into the household is not enough (B20, B21,
 * ADR 0010): where it does not let somebody without an account sign up, they need an invitation to
 * FinTrack first. `null` while it does, and while the app does not know (`signupAllowed` is `null`).
 *
 * The administrator reads that they can do it themselves (B35). In `closed` mode such an invitation would not help
 * either, so the text does not name it.
 */
export function accountHint(signupAllowed: () => boolean | null): Signal<string | null> {
  const session = inject(SessionService);
  return computed(() => {
    if (signupAllowed() !== false) return null;
    if (session.config()?.registrationMode === 'closed') return 'household.invite.accountClosed';
    return session.user()?.isInstanceAdmin ? ADMIN_HINT : 'household.invite.accountNeeded';
  });
}
