import { Module } from '@nestjs/common';
import { HouseholdAccessModule } from '../households/access/household-access.module.js';
import { GoalsService } from './goals.service.js';
import { HouseholdGoalsController } from './household-goals.controller.js';

/** The savings goals of a household. */
@Module({
  imports: [HouseholdAccessModule],
  controllers: [HouseholdGoalsController],
  providers: [GoalsService],
})
export class GoalsModule {}
