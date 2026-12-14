import { Module } from '@nestjs/common';
import { HouseholdAccessModule } from '../households/access/household-access.module.js';
import { AccountGoalsController } from './account-goals.controller.js';
import { GoalsController } from './goals.controller.js';
import { GoalsService } from './goals.service.js';
import { HouseholdGoalsController } from './household-goals.controller.js';

/** The savings goals of a household. */
@Module({
  imports: [HouseholdAccessModule],
  controllers: [HouseholdGoalsController, GoalsController, AccountGoalsController],
  providers: [GoalsService],
})
export class GoalsModule {}
