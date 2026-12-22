import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { ExclusiveSlot } from '../common/exclusive-slot.js';
import { HouseholdAccessModule } from '../households/access/household-access.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { BookingsController } from './bookings.controller.js';
import { BookingsService } from './bookings.service.js';
import { DeletedCleanup } from './deleted-cleanup.js';
import { BookingsExportService } from './export/bookings-export.service.js';
import { PDF_RENDER_SLOT, PDF_WAIT_MS } from './export/pdf-slot.js';
import { GoalCyclesController } from './goal-cycles.controller.js';
import { HouseholdBookingsController } from './household-bookings.controller.js';

/** The deposits and withdrawals of the savings goals, their cycles and their export. */
@Module({
  imports: [AuditModule, AuthModule, HouseholdAccessModule, NotificationsModule],
  controllers: [HouseholdBookingsController, BookingsController, GoalCyclesController],
  providers: [
    BookingsService,
    BookingsExportService,
    DeletedCleanup,
    { provide: PDF_RENDER_SLOT, useFactory: () => new ExclusiveSlot(PDF_WAIT_MS) },
  ],
})
export class BookingsModule {}
