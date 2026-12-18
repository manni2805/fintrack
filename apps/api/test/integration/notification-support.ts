import { randomUUID } from 'node:crypto';
import type { NotificationPreferences } from '@fintrack/shared';
import { uuidv7 } from '../../src/common/uuid.js';
import { Notification } from '../../src/notifications/notification.entity.js';
import { PEOPLE, type Person } from './account-support.js';
import { RatesTestApp } from './rate-support.js';
import type { BrowserSession } from './support.js';

/** The API and the people of the account tests, with helpers for notifications (S18, S19). */
export class NotificationsTestApp extends RatesTestApp {
  /** The browser session of a person, for requests without the CSRF token. */
  sessionOf(person: Person): BrowserSession {
    return this.sessions[person];
  }

  /** Every stored notification, oldest first. */
  storedNotifications(): Promise<Notification[]> {
    return this.dataSource
      .getRepository(Notification)
      .find({ order: { createdAt: 'ASC', id: 'ASC' } });
  }

  /** The people the rows belong to, each once, in the order of `PEOPLE`. */
  people(rows: readonly Pick<Notification, 'userId'>[]): Person[] {
    const ids = new Set(rows.map((row) => row.userId));
    return PEOPLE.filter((person) => ids.has(this.users[person].id));
  }

  /** Stores the notification settings of a person as they are; `{}` brings back the defaults. */
  async setNotifications(person: Person, stored: Partial<NotificationPreferences>): Promise<void> {
    await this.dataSource.query(
      'UPDATE user_preferences SET notifications = $2 WHERE user_id = $1',
      [this.users[person].id, stored],
    );
  }

  /** A notification of a person, written directly to the database. */
  async seedNotification(
    person: Person,
    householdId: string,
    values: Partial<Notification> = {},
  ): Promise<string> {
    const createdAt = values.createdAt ?? this.clock.now();
    const id = values.id ?? uuidv7(createdAt);
    await this.dataSource.getRepository(Notification).insert({
      id,
      userId: this.users[person].id,
      householdId,
      kind: 'goalReached',
      subjectId: randomUUID(),
      aboutDate: '2026-12-14',
      params: { goalName: 'Urlaub', amountCents: 54_000 },
      target: { goalId: randomUUID() },
      createdAt,
      readAt: null,
      ...values,
    });
    return id;
  }
}
