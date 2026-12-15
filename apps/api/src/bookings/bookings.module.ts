import { Module } from '@nestjs/common';
import { HouseholdAccessModule } from '../households/access/household-access.module.js';
import { BookingsController } from './bookings.controller.js';
import { BookingsService } from './bookings.service.js';
import { GoalCyclesController } from './goal-cycles.controller.js';
import { HouseholdBookingsController } from './household-bookings.controller.js';

/** The deposits and withdrawals of the savings goals, and their cycles. */
@Module({
  imports: [HouseholdAccessModule],
  controllers: [HouseholdBookingsController, BookingsController, GoalCyclesController],
  providers: [BookingsService],
})
export class BookingsModule {}
