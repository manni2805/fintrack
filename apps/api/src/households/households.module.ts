import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { HouseholdAccessModule } from './access/household-access.module.js';
import { HouseholdsController } from './households.controller.js';
import { HouseholdsService } from './households.service.js';

/** Shared households, their members and invitations (ADR 0011, ADR 0010). */
@Module({
  imports: [AuditModule, HouseholdAccessModule],
  controllers: [HouseholdsController],
  providers: [HouseholdsService],
  exports: [HouseholdsService],
})
export class HouseholdsModule {}
