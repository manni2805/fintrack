import type { HouseholdMembership } from '@fintrack/shared';
import { householdNotFound } from '../households/access/household-access.js';

/**
 * 404 unless the household is the managing user's private one. For what a share never shows: the
 * list of persons and the banks of B12 (ADR 0011, exception).
 */
export function requireOwningHousehold(membership: HouseholdMembership): void {
  if (!membership.isPrivate) throw householdNotFound();
}
