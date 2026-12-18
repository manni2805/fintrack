import { Module } from '@nestjs/common';
import { NotificationsService } from './notifications.service.js';

/** The in-app notifications of the users (S18, ADR 0026). */
@Module({
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
