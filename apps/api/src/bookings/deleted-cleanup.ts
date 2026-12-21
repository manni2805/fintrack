import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CLOCK, type Clock } from '../common/clock.js';
import { describeError } from '../http/problem-details.filter.js';

/** How often deleted bookings and usages are purged (data model: job `cleanup.deleted`, hourly). */
const PURGE_INTERVAL_MS = 60 * 60 * 1000;

/** How long a deleted row stays before it is purged; the undo window is much shorter. */
const KEEP_DELETED_MS = 24 * 60 * 60 * 1000;

/**
 * Purges bookings and exemption usages deleted more than 24 hours ago, at start and then every hour, in the API process
 * like `SecurityCleanup` until pg-boss arrives. A payout whose delete reopened a cycle no longer has
 * a `goal_cycle` row, and no other completed payout can be deleted, so nothing refers to them; nothing
 * refers to a usage.
 */
@Injectable()
export class DeletedCleanup implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('Cleanup');
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly dataSource: DataSource,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.run();
    this.timer = setInterval(() => void this.run(), PURGE_INTERVAL_MS);
    // The timer alone never keeps the process alive.
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  /** One pass; a failure is logged and retried at the next interval. */
  async run(): Promise<void> {
    try {
      const before = new Date(this.clock.now().getTime() - KEEP_DELETED_MS);
      const [, count] = (await this.dataSource.query('DELETE FROM booking WHERE deleted_at < $1', [
        before,
      ])) as [unknown, number];
      if (count > 0) this.logger.log('Purged deleted bookings', { count });
      const [, usages] = (await this.dataSource.query(
        'DELETE FROM exemption_usage WHERE deleted_at < $1',
        [before],
      )) as [unknown, number];
      if (usages > 0) this.logger.log('Purged deleted exemption usages', { count: usages });
    } catch (error) {
      this.logger.error('Purging deleted rows failed', describeError(error));
    }
  }
}
