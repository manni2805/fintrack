import { Module } from '@nestjs/common';
import { HouseholdAccess } from './household-access.js';
import { HouseholdGuard } from './household.guard.js';
import { RecordAccess } from './record-access.js';
import { RecordGuard } from './record.guard.js';

/** The central guards and the scoped lookups of households and their records (ADR 0011). */
@Module({
  providers: [HouseholdAccess, HouseholdGuard, RecordAccess, RecordGuard],
  exports: [HouseholdAccess, HouseholdGuard, RecordAccess, RecordGuard],
})
export class HouseholdAccessModule {}
