import { Module } from '@nestjs/common';
import { HouseholdAccessModule } from '../households/access/household-access.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { GoalRatesController } from './goal-rates.controller.js';
import { HouseholdRatesController } from './household-rates.controller.js';
import { RatesController } from './rates.controller.js';
import { RatesRun } from './rates-run.js';
import { RatesService } from './rates.service.js';

/** The savings rates of the goals and the run that books their due dates. */
@Module({
  imports: [HouseholdAccessModule, NotificationsModule],
  controllers: [HouseholdRatesController, GoalRatesController, RatesController],
  providers: [RatesService, RatesRun],
})
export class RatesModule {}
