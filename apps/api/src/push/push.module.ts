import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PushController } from './push.controller.js';
import { PushSubscriptions } from './push-subscriptions.service.js';

/** Web Push to the devices of the users (ADR 0031). */
@Module({
  imports: [AuthModule],
  controllers: [PushController],
  providers: [PushSubscriptions],
})
export class PushModule {}
