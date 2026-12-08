import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { describeError } from '../../http/problem-details.filter.js';
import { SessionService } from './session.service.js';

/** How often expired rows are deleted (data model: job `cleanup.security`, hourly). */
export const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

/**
 * Deletes expired sessions and pre-sessions at start and then every hour, in the API process.
 * pg-boss arrives later; until then a timer is enough for a single API instance. Expired sessions
 * that are presented are also deleted on access (`SessionService`).
 */
@Injectable()
export class SecurityCleanup implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('Cleanup');
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly sessions: SessionService) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.run();
    this.timer = setInterval(() => void this.run(), CLEANUP_INTERVAL_MS);
    // The timer alone never keeps the process alive.
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  /** One clean-up pass; a failure is logged and retried at the next interval. */
  async run(): Promise<void> {
    try {
      const sessions = await this.sessions.deleteExpired();
      if (sessions > 0) this.logger.log('Deleted expired sessions', { count: sessions });
    } catch (error) {
      this.logger.error('Clean-up failed', describeError(error));
    }
  }
}
