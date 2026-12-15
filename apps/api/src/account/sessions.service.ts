import { ErrorCode, type SessionInfo } from '@fintrack/shared';
import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { RateLimiter } from '../auth/rate-limit/rate-limiter.js';
import { RATE_LIMITS } from '../auth/rate-limit/rate-limits.js';
import type { SignedInSession } from '../auth/session/auth.guard.js';
import { SessionService } from '../auth/session/session.service.js';
import { requireUser } from '../auth/sign-in/lock-user.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { ApiException } from '../http/api-exception.js';
import { clientAddress } from '../http/client-address.js';

interface SessionRow {
  id: string;
  public_id: string;
  created_at: Date;
  last_seen_at: Date;
  user_agent: string | null;
}

/**
 * The user's own signed-in sessions (S15, ADR 0012): listed by their random `publicId`, never by
 * the internal id; ending one of another user answers 404 like an unknown one.
 */
@Injectable()
export class SessionsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly sessions: SessionService,
    private readonly limiter: RateLimiter,
    private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Unexpired sessions of the user: the current one first, then by last use. */
  async list(session: SignedInSession): Promise<SessionInfo[]> {
    const rows = (await this.dataSource.query(
      `SELECT id, public_id, created_at, last_seen_at, user_agent
         FROM user_session
        WHERE user_id = $1 AND idle_expires_at > $2 AND absolute_expires_at > $2
        ORDER BY id = $3 DESC, last_seen_at DESC, created_at DESC, public_id`,
      [session.userId, this.clock.now(), session.id],
    )) as SessionRow[];
    return rows.map((row) => ({
      publicId: row.public_id,
      createdAt: row.created_at.toISOString(),
      lastSeenAt: row.last_seen_at.toISOString(),
      userAgent: row.user_agent,
      current: row.id === session.id,
    }));
  }

  /**
   * Ends one of the user's sessions; 404 NOT_FOUND if the user has no such session. Returns whether
   * it was the current one (then the caller clears the cookie: the user signed out).
   */
  async end(
    publicId: string,
    session: SignedInSession,
    request: Request,
  ): Promise<{ current: boolean }> {
    const ip = await this.consume(session, request);
    return this.dataSource.transaction(async (manager) => {
      await requireUser(session.userId, manager);
      const [row] = (await manager.query(
        `DELETE FROM user_session
          WHERE public_id = $1 AND user_id = $2 AND idle_expires_at > $3 AND absolute_expires_at > $3
          RETURNING id`,
        [publicId, session.userId, this.clock.now()],
      )) as [{ id: string }[], number];
      const ended = row[0];
      if (ended === undefined) throw new ApiException(404, ErrorCode.NOT_FOUND);
      const current = ended.id === session.id;
      await this.audit.record(
        {
          action: 'auth.session.ended',
          actorUserId: session.userId,
          target: { type: 'user_session', id: ended.id },
          meta: { ip, current },
        },
        manager,
      );
      return { current };
    });
  }

  /** Ends every session of the user except the current one ("Sign out everywhere else"). */
  async endOthers(session: SignedInSession, request: Request): Promise<void> {
    const ip = await this.consume(session, request);
    await this.dataSource.transaction(async (manager) => {
      await requireUser(session.userId, manager);
      const endedSessions = await this.sessions.endAllOfUser(session.userId, manager, session.id);
      await this.audit.record(
        {
          action: 'auth.session.endedOthers',
          actorUserId: session.userId,
          meta: { ip, endedSessions },
        },
        manager,
      );
    });
  }

  private async consume(session: SignedInSession, request: Request): Promise<string> {
    const ip = clientAddress(request);
    await this.limiter.consume(
      [{ limit: RATE_LIMITS.sessionEndAccount, subject: session.userId }],
      ip,
    );
    return ip;
  }
}
