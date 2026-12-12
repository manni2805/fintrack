import { Module } from '@nestjs/common';
import { HouseholdAccess } from './household-access.js';
import { HouseholdGuard } from './household.guard.js';

/** The central household guard and the scoped membership lookup (ADR 0011). */
@Module({
  providers: [HouseholdAccess, HouseholdGuard],
  exports: [HouseholdAccess, HouseholdGuard],
})
export class HouseholdAccessModule {}
