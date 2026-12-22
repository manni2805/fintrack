import type { HouseholdMembership } from '@fintrack/shared';
import { householdNotFound } from '../households/access/household-access.js';

/**
 * What only the managing user sees: the persons and the banks for B12. They are never part of a share
 * (ADR 0011, exception), so every household but the own private one answers 404.
 */
export function requireOwningHousehold(membership: HouseholdMembership): void {
  if (!membership.isPrivate) throw householdNotFound();
}
