import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { AuditService } from '../../audit/audit.service.js';
import { describeError } from '../../http/problem-details.filter.js';
import { InvitationRetention } from '../../invitations/invitation-retention.service.js';
import { SecondFactorService } from '../mfa/second-factor.service.js';
import { PasswordResetLinks } from '../password/password-reset-links.js';
import { RateLimiter } from '../rate-limit/rate-limiter.js';
import { SessionService } from './session.service.js';

/** How often expired rows are deleted (data model: job `cleanup.security`, hourly). */
export const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

/**
 * Deletes expired sessions, pre-sessions, reset links, unconfirmed authenticators, rate-limit windows,
 * and invitations and audit events past their retention at start and then every hour, in the API process.
 * pg-boss arrives later; until then a timer is enough for a single API instance. Expired sessions
 * that are presented are also deleted on access (`SessionService`).
 */
@Injectable()
export class SecurityCleanup implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('Cleanup');
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly sessions: SessionService,
    private readonly limiter: RateLimiter,
    private readonly audit: AuditService,
    private readonly resetLinks: PasswordResetLinks,
    private readonly factors: SecondFactorService,
    private readonly invitations: InvitationRetention,
  ) {}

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
      const resetLinks = await this.resetLinks.deleteExpired();
      if (resetLinks > 0) this.logger.log('Deleted expired reset links', { count: resetLinks });
      const enrolments = await this.factors.deleteUnconfirmed();
      if (enrolments > 0)
        this.logger.log('Deleted unconfirmed authenticators', { count: enrolments });
      const invitations = await this.invitations.deletePastRetention();
      if (invitations > 0)
        this.logger.log('Deleted invitations past their retention', { count: invitations });
      const windows = await this.limiter.deleteExpired();
      if (windows > 0) this.logger.log('Deleted expired rate-limit windows', { count: windows });
      const events = await this.audit.deleteExpired();
      if (events > 0)
        this.logger.log('Deleted audit events past their retention', { count: events });
    } catch (error) {
      this.logger.error('Clean-up failed', describeError(error));
    }
  }
}
