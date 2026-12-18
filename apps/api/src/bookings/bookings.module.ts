import { Module } from '@nestjs/common';
import { HouseholdAccessModule } from '../households/access/household-access.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { BookingsController } from './bookings.controller.js';
import { BookingsService } from './bookings.service.js';
import { DeletedCleanup } from './deleted-cleanup.js';
import { GoalCyclesController } from './goal-cycles.controller.js';
import { HouseholdBookingsController } from './household-bookings.controller.js';

/** The deposits and withdrawals of the savings goals, and their cycles. */
@Module({
  imports: [HouseholdAccessModule, NotificationsModule],
  controllers: [HouseholdBookingsController, BookingsController, GoalCyclesController],
  providers: [BookingsService, DeletedCleanup],
})
export class BookingsModule {}
