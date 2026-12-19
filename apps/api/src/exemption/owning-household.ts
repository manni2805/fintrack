import type { HouseholdMembership } from '@fintrack/shared';
import { householdNotFound } from '../households/access/household-access.js';

/**
 * Exemption data is read only in the household that owns it, the managing user's private household,
 * for now. Reading it through a household it is shared into comes with the shares (ADR 0011,
 * exception); until then such a household answers 404 like any other.
 */
export function requireOwningHousehold(membership: HouseholdMembership): void {
  if (!membership.isPrivate) throw householdNotFound();
}
