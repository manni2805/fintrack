import { request } from 'node:https';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { BackgroundTasks } from '../common/background-tasks.js';
import { PUSH_TASKS, PushDelivery } from './push-delivery.service.js';
import { PushDevices } from './push-devices.service.js';
import { PUSH_REQUEST, PushSender } from './push-sender.service.js';
import { PushController } from './push.controller.js';
import { PushTestController } from './push-test.controller.js';
import { PushTestService } from './push-test.service.js';
import { PushSubscriptions } from './push-subscriptions.service.js';

/** Web Push to the devices of the users (ADR 0031). */
@Module({
  imports: [AuthModule],
  controllers: [PushController, PushTestController],
  providers: [
    PushSubscriptions,
    PushDevices,
    PushDelivery,
    PushSender,
    PushTestService,
    { provide: PUSH_REQUEST, useValue: request },
    // A batch is one task: a request that told something, or the daily run.
    { provide: PUSH_TASKS, useFactory: () => new BackgroundTasks({ running: 2, queued: 500 }) },
  ],
})
export class PushModule {}
