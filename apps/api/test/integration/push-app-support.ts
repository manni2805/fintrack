import type { PushPayload } from '@fintrack/shared';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import type { BackgroundTasks } from '../../src/common/background-tasks.js';
import {
  type NotificationDraft,
  NotificationsService,
} from '../../src/notifications/notifications.service.js';
import { PUSH_TASKS } from '../../src/push/push-delivery.service.js';
import { FakePushService } from '../fake-push-service.js';
import { TestDevice, testVapidKeys } from '../push-support.js';
import type { Person } from './account-support.js';
import { NotificationsTestApp } from './notification-support.js';

/** The API with VAPID keys and a push service on this machine. */
export class PushTestApp extends NotificationsTestApp {
  readonly service = new FakePushService();
  readonly vapid = testVapidKeys();

  override async start(): Promise<void> {
    await this.service.start();
    await super.start({ webPush: this.vapid }, { pushRequest: this.service.request });
  }

  override async stop(): Promise<void> {
    await super.stop();
    await this.service.stop();
  }

  /** No device, no notification and no counted request. */
  async reset(): Promise<void> {
    await this.delivered();
    this.service.reset();
    for (const table of ['push_subscription', 'notification', 'rate_limit_counter']) {
      await this.dataSource.query(`DELETE FROM ${table}`);
    }
    await this.dataSource.query(`UPDATE user_preferences SET notifications = '{}'`);
  }

  /** Turns Web Push on for the signed-in device of a person. */
  async device(person: Person, device = new TestDevice()): Promise<TestDevice> {
    await this.send(person, 'post', '/push/subscription').send(device.subscription).expect(204);
    return device;
  }

  /** Waits until everything that was announced has been sent. */
  delivered(): Promise<void> {
    return this.app.get<BackgroundTasks>(PUSH_TASKS).drain();
  }

  /** Tells the members of a household that a goal was reached, `count` times, in one transaction. */
  async tell(
    householdId: string,
    values: Partial<NotificationDraft> = {},
    count = 1,
  ): Promise<void> {
    await this.app.get(DataSource).transaction((manager) =>
      this.app.get(NotificationsService).notify(
        manager,
        householdId,
        Array.from({ length: count }, () => ({
          kind: 'goalReached' as const,
          subjectId: randomUUID(),
          aboutDate: '2026-12-14',
          params: { goalName: 'Urlaub', amountCents: 54_000 },
          target: { goalId: randomUUID() },
          ...values,
        })),
      ),
    );
    await this.delivered();
  }

  /** The texts a device received. */
  texts(device: TestDevice): string[] {
    return this.messages(device).map(({ notification }) =>
      `${notification.title} | ${notification.body}`.trim(),
    );
  }

  messages(device: TestDevice): PushPayload[] {
    return this.service.messagesFor(device);
  }
}
