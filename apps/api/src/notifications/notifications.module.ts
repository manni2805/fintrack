import { Module } from '@nestjs/common';
import { NotificationInbox } from './notification-inbox.service.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';

/** The in-app notifications of the users (S18, ADR 0026). */
@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService, NotificationInbox],
  exports: [NotificationsService],
})
export class NotificationsModule {}
