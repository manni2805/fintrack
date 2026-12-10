import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import { DataSource, type EntityManager, LessThanOrEqual } from 'typeorm';
import { CLOCK, type Clock } from '../../common/clock.js';
import { uuidv7 } from '../../common/uuid.js';
import { shortUserAgent } from '../../http/user-agent.js';
import { UserSession } from '../../identity/user-session.entity.js';
import { SESSION_COOKIE, readSessionCookie, sessionCookieOptions } from './session-cookie.js';
import { isExpired, newSessionTimes, touchedTimes } from './session-lifetime.js';
import { deriveCsrfToken, newSessionToken, sha256 } from './tokens.js';

/** The valid session of a request. Never sent to a client. */
export interface ActiveSession {
  id: string;
  /** `null` for an anonymous pre-session. */
  userId: string | null;
  /** The cookie value, needed to derive the CSRF token. */
  token: string;
  csrfTokenHash: Buffer;
}

/** What a signed-in session records about its start (session list S15, ADR 0012). */
export interface SessionDetails {
  /** The `User-Agent` header as sent; stored shortened (`shortUserAgent`). */
  userAgent?: unknown;
  /** The user typed the password for this session: sets `reauthenticated_at`. */
  passwordConfirmed?: boolean;
}

/** The details of a session that starts because the user just typed their password. */
export function passwordSession(request: Request): SessionDetails {
  return { userAgent: request.headers['user-agent'], passwordConfirmed: true };
}

/** A session that was just created; its token goes into the cookie, never into a body. */
export interface StartedSession extends ActiveSession {
  absoluteExpiresAt: Date;
}

/**
 * Server-side sessions (ADR 0012): random 256-bit tokens stored only as SHA-256, anonymous
 * pre-sessions for the CSRF token of public forms, idle and absolute expiry. Expired sessions are
 * deleted when they are presented and by the periodic clean-up.
 */
@Injectable()
export class SessionService {
  /** One lookup per request, shared by the guards and the handler. */
  private readonly perRequest = new WeakMap<Request, Promise<ActiveSession | null>>();

  constructor(
    private readonly dataSource: DataSource,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** The valid session of the request's cookie, or `null`. */
  current(request: Request): Promise<ActiveSession | null> {
    let session = this.perRequest.get(request);
    if (session === undefined) {
      session = this.lookUp(readSessionCookie(request.headers.cookie));
      this.perRequest.set(request, session);
    }
    return session;
  }

  /**
   * Creates a session with a new token – never one the client chose. `userId` null creates an
   * anonymous pre-session, which records no details.
   */
  async start(
    userId: string | null,
    manager?: EntityManager,
    details: SessionDetails = {},
  ): Promise<StartedSession> {
    const now = this.clock.now();
    const token = newSessionToken();
    const row: UserSession = {
      id: uuidv7(now),
      publicId: randomUUID(),
      userId,
      tokenHash: sha256(token),
      csrfTokenHash: sha256(deriveCsrfToken(token)),
      ...newSessionTimes(now, userId !== null),
      reauthenticatedAt: userId !== null && details.passwordConfirmed === true ? now : null,
      userAgent: userId === null ? null : shortUserAgent(details.userAgent),
    };
    await (manager ?? this.dataSource.manager).insert(UserSession, row);
    return {
      id: row.id,
      userId,
      token,
      csrfTokenHash: row.csrfTokenHash,
      absoluteExpiresAt: row.absoluteExpiresAt,
    };
  }

  async end(sessionId: string, manager?: EntityManager): Promise<void> {
    await (manager ?? this.dataSource.manager).delete(UserSession, { id: sessionId });
  }

  /**
   * Ends every session of a user – after a password reset – or every one except `keepSessionId`
   * (sign out everywhere else). Returns how many ended.
   */
  async endAllOfUser(
    userId: string,
    manager?: EntityManager,
    keepSessionId: string | null = null,
  ): Promise<number> {
    const [, count] = (await (manager ?? this.dataSource.manager).query(
      'DELETE FROM user_session WHERE user_id = $1 AND ($2::uuid IS NULL OR id <> $2::uuid)',
      [userId, keepSessionId],
    )) as [unknown, number];
    return count;
  }

  /** Makes `session` the current one of `request` (after a sign-in replaced the old one). */
  replaceCurrent(request: Request, session: ActiveSession | null): void {
    this.perRequest.set(request, Promise.resolve(session));
  }

  /** Deletes every session past its idle or absolute deadline; returns how many. */
  async deleteExpired(): Promise<number> {
    const now = this.clock.now();
    const result = await this.dataSource
      .createQueryBuilder()
      .delete()
      .from(UserSession)
      .where([{ idleExpiresAt: LessThanOrEqual(now) }, { absoluteExpiresAt: LessThanOrEqual(now) }])
      .execute();
    return result.affected ?? 0;
  }

  private async lookUp(token: string | undefined): Promise<ActiveSession | null> {
    if (token === undefined) return null;
    const sessions = this.dataSource.getRepository(UserSession);
    const row = await sessions.findOneBy({ tokenHash: sha256(token) });
    if (row === null) return null;
    const now = this.clock.now();
    if (isExpired(row, now)) {
      await sessions.delete({ id: row.id });
      return null;
    }
    const touched = touchedTimes(row, now, row.userId !== null);
    if (touched !== null) await sessions.update({ id: row.id }, touched);
    return { id: row.id, userId: row.userId, token, csrfTokenHash: row.csrfTokenHash };
  }
}

export function setSessionCookie(response: Response, session: StartedSession): void {
  response.cookie(SESSION_COOKIE, session.token, sessionCookieOptions(session.absoluteExpiresAt));
}

/** Removes the cookie: same attributes, expiry in the past (Express's `clearCookie`). */
export function clearSessionCookie(response: Response): void {
  const options = sessionCookieOptions(new Date(0));
  delete options.expires;
  response.clearCookie(SESSION_COOKIE, options);
}
