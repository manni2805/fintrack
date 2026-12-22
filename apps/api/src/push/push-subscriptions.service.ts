import { ErrorCode, type PushSubscriptionRequest } from '@fintrack/shared';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { RateLimiter } from '../auth/rate-limit/rate-limiter.js';
import { RATE_LIMITS } from '../auth/rate-limit/rate-limits.js';
import type { SignedInSession } from '../auth/session/auth.guard.js';
import { lockUser } from '../auth/sign-in/lock-user.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { uuidv7 } from '../common/uuid.js';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { ApiException } from '../http/api-exception.js';
import { PushSubscription } from './push-subscription.entity.js';

/** The most devices with Web Push per user; registering one more drops the oldest (ADR 0031). */
export const MAX_PUSH_SUBSCRIPTIONS = 10;

/** The devices of the users that get Web Push (ADR 0031). */
@Injectable()
export class PushSubscriptions {
  constructor(
    private readonly dataSource: DataSource,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly limiter: RateLimiter,
  ) {}

  /**
   * Turns Web Push on for the device of this session. It replaces what the session had and takes the
   * endpoint over from whoever had it: a browser has one endpoint for everybody who signs in on it,
   * and only the person signed in now may get messages there.
   */
  async register(
    session: SignedInSession,
    ip: string,
    request: PushSubscriptionRequest,
  ): Promise<void> {
    if (this.config.webPush === null) throw new ApiException(409, ErrorCode.PUSH_DISABLED);
    await this.limiter.consume(
      [{ limit: RATE_LIMITS.pushSubscriptionAccount, subject: session.userId }],
      ip,
    );
    await this.dataSource.transaction(async (manager) => {
      await this.lockSession(session, manager);
      await manager.query(
        `DELETE FROM push_subscription WHERE id IN (
           SELECT id FROM push_subscription WHERE endpoint = $1 OR session_id = $2
            ORDER BY id FOR UPDATE)`,
        [request.endpoint, session.id],
      );
      const now = this.clock.now();
      // Somebody else may register the same endpoint at this moment: the later one keeps it.
      await manager.query(
        `INSERT INTO push_subscription (id, user_id, session_id, endpoint, p256dh, auth, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (endpoint) DO UPDATE
            SET id = excluded.id, user_id = excluded.user_id, session_id = excluded.session_id,
                p256dh = excluded.p256dh, auth = excluded.auth, created_at = excluded.created_at`,
        [
          uuidv7(now),
          session.userId,
          session.id,
          request.endpoint,
          request.keys.p256dh,
          request.keys.auth,
          now,
        ],
      );
      await manager.query(
        `DELETE FROM push_subscription WHERE id IN (
           SELECT id FROM push_subscription
            WHERE user_id = $1 AND session_id <> $2 ORDER BY created_at DESC, id DESC
           OFFSET $3 FOR UPDATE SKIP LOCKED)`,
        [session.userId, session.id, MAX_PUSH_SUBSCRIPTIONS - 1],
      );
    });
  }

  /** Turns Web Push off for the device of this session; nothing happens if it was off. */
  async remove(session: SignedInSession): Promise<void> {
    await this.dataSource.getRepository(PushSubscription).delete({ sessionId: session.id });
  }

  /**
   * The user and the session stay until the end of the transaction, in the order in which ending a
   * session and replacing it lock them. 401 if either is gone meanwhile.
   */
  private async lockSession(session: SignedInSession, manager: EntityManager): Promise<void> {
    const user = await lockUser(session.userId, manager);
    const rows = (await manager.query(
      'SELECT 1 FROM user_session WHERE id = $1 AND user_id = $2 FOR KEY SHARE',
      [session.id, session.userId],
    )) as unknown[];
    if (user === null || user.deactivated || rows.length === 0) {
      throw new ApiException(401, ErrorCode.UNAUTHENTICATED);
    }
  }
}
