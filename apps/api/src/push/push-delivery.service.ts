import {
  type NotificationKind,
  type NotificationParams,
  type NotificationTarget,
  PUSH_CLICK_PATH,
  type PushPayload,
  canSeeNotification,
  isNotificationOn,
  notificationPreferences,
  renderPush,
  renderPushSummary,
  todayIn,
} from '@fintrack/shared';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { DataSource, type EntitySubscriberInterface, type TransactionCommitEvent } from 'typeorm';
import type { BackgroundTasks } from '../common/background-tasks.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import {
  MEMBERSHIP_COLUMNS,
  type MembershipRow,
  membershipOf,
} from '../households/access/household-access.js';
import { mailLanguage } from '../mail/mail-language.js';
import { PushDevices } from './push-devices.service.js';
import { pushPayload } from './push-message.js';
import { releaseNotifications } from './push-outbox.js';
import type { PushOutcome } from './push-sender.service.js';

/** Runs the deliveries after the response; not the queue of the mails, so neither blocks the other. */
export const PUSH_TASKS = Symbol('PUSH_TASKS');

/**
 * The most messages one request or one daily run sends to a device; when there are more, one message
 * says how many (ADR 0031).
 */
export const MAX_PUSHES_PER_BATCH = 3;

/** How many users of a batch are served at once; the devices of one user follow each other. */
const PARALLEL_USERS = 4;

interface NotificationRow extends MembershipRow {
  id: string;
  kind: NotificationKind;
  params: NotificationParams;
  target: NotificationTarget;
  notifications: unknown;
  language: string | null;
  time_zone: string | null;
}

/** What a batch did: counts and error classes only, so it can be logged (ADR 0019). */
interface Tally {
  accepted: number;
  gone: number;
  failed: number;
  errors: Record<string, number>;
}

/**
 * Sends new notifications as Web Push (ADR 0031): after the commit of what they tell and after the
 * response, never as a part of either. If it fails, the notification is still in the app.
 */
@Injectable()
export class PushDelivery
  implements EntitySubscriberInterface, OnModuleInit, OnApplicationShutdown
{
  private readonly logger = new Logger('WebPush');
  private stopping = false;

  constructor(
    private readonly dataSource: DataSource,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(PUSH_TASKS) private readonly tasks: BackgroundTasks,
    private readonly devices: PushDevices,
  ) {}

  /** Without VAPID keys it never hears of a notification. */
  onModuleInit(): void {
    if (this.config.webPush !== null) this.dataSource.subscribers.push(this);
  }

  /** The queue waits for what is running; that ends after the messages that are on their way. */
  onApplicationShutdown(): void {
    this.stopping = true;
  }

  /** TypeORM calls it for savepoints too; only the end of the transaction counts. */
  afterTransactionCommit({ queryRunner }: TransactionCommitEvent): void {
    if (queryRunner.isTransactionActive) return;
    releaseNotifications(queryRunner, (ids) => {
      this.tasks.run('push.delivery', () => this.deliver(ids));
    });
  }

  private async deliver(notificationIds: readonly string[]): Promise<void> {
    const users = (await this.dataSource.query(
      `SELECT DISTINCT n.user_id FROM notification n
        WHERE n.id = ANY($1::uuid[])
          AND EXISTS (SELECT 1 FROM push_subscription d WHERE d.user_id = n.user_id)`,
      [notificationIds],
    )) as { user_id: string }[];
    const tally: Tally = { accepted: 0, gone: 0, failed: 0, errors: {} };
    const worker = async () => {
      for (let next = users.pop(); next !== undefined; next = users.pop()) {
        await this.deliverTo(next.user_id, notificationIds, tally);
      }
    };
    await Promise.all(Array.from({ length: PARALLEL_USERS }, worker));
    if (tally.accepted + tally.gone + tally.failed > 0) {
      this.logger.log('Web Push delivery', { ...tally });
    }
  }

  /** Reads everything again just before sending: the rights, the settings and the sessions. */
  private async deliverTo(
    userId: string,
    notificationIds: readonly string[],
    tally: Tally,
  ): Promise<void> {
    if (this.stopping) return;
    const payloads = await this.payloads(userId, notificationIds);
    if (payloads.length === 0) return;
    for (const device of await this.devices.ofUser(userId)) {
      for (const payload of payloads) {
        if (this.stopping) return;
        const outcome = await this.devices.send(device, payload);
        count(tally, outcome);
        // The next message would end the same way.
        if (outcome.result !== 'accepted') break;
      }
    }
  }

  private async payloads(
    userId: string,
    notificationIds: readonly string[],
  ): Promise<PushPayload[]> {
    const rows = (await this.dataSource.query(
      `SELECT n.id, n.kind, n.params, n.target, p.notifications, p.language_code AS language,
              h.time_zone,
              ${MEMBERSHIP_COLUMNS}
         FROM notification n
         LEFT JOIN household h ON h.id = n.household_id
         LEFT JOIN household_member m ON m.household_id = n.household_id AND m.user_id = n.user_id
         LEFT JOIN user_preferences p ON p.user_id = n.user_id
        WHERE n.user_id = $1 AND n.id = ANY($2::uuid[]) AND n.read_at IS NULL
          AND (n.household_id IS NULL OR m.user_id IS NOT NULL)
        ORDER BY n.created_at, n.id`,
      [userId, notificationIds],
    )) as NotificationRow[];
    const [first] = rows;
    if (first === undefined) return [];
    const preferences = notificationPreferences(first.notifications);
    // The rules of the list in the app; `admin` protects the person and cannot be turned off.
    const visible = rows.filter(
      ({ kind, ...row }) =>
        kind === 'admin' ||
        (canSeeNotification(membershipOf(row), kind) && isNotificationOn(preferences, kind)),
    );
    const [newest] = visible.slice(-1);
    if (newest === undefined) return [];
    const language = mailLanguage(first.language, undefined);
    const { lockScreen } = preferences;
    const path = PUSH_CLICK_PATH;
    if (visible.length > MAX_PUSHES_PER_BATCH) {
      const text = renderPushSummary(visible.length, { language, lockScreen });
      return [pushPayload(text, { id: null, tag: newest.id, language, path })];
    }
    const now = this.clock.now();
    return visible.map(({ id, kind, params, target, time_zone: timeZone }) =>
      pushPayload(
        renderPush(
          { kind, params, aboutReader: target.memberId === userId },
          // Without a household, as for `admin`, the day in the default time zone (ADR 0032).
          { language, lockScreen, today: todayIn(timeZone, now) },
        ),
        { id, tag: id, language, path },
      ),
    );
  }
}

function count(tally: Tally, outcome: PushOutcome): void {
  tally[outcome.result] += 1;
  if (outcome.result === 'failed') {
    tally.errors[outcome.reason] = (tally.errors[outcome.reason] ?? 0) + 1;
  }
}
