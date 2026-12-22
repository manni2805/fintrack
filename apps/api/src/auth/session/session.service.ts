import { randomUUID } from 'node:crypto';
import { ErrorCode } from '@fintrack/shared';
import { Inject, Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import { DataSource, type EntityManager, IsNull, LessThanOrEqual, Not } from 'typeorm';
import { CLOCK, type Clock } from '../../common/clock.js';
import { uuidv7 } from '../../common/uuid.js';
import { ApiException } from '../../http/api-exception.js';
import { shortUserAgent } from '../../http/user-agent.js';
import {
  type AuthMethod,
  type PendingPurpose,
  UserSession,
} from '../../identity/user-session.entity.js';
import { PushSubscription } from '../../push/push-subscription.entity.js';
import { MfaPolicyService } from '../mfa/mfa-policy.service.js';
import { lacksSecondFactor } from '../sign-in/next-sign-in-step.js';
import { endSessionsOfUser } from './end-sessions.js';
import { SESSION_COOKIE, readSessionCookie, sessionCookieOptions } from './session-cookie.js';
import { type SessionTimes, isExpired, newSessionTimes, touchedTimes } from './session-lifetime.js';
import { deriveCsrfToken, newSessionToken, sha256 } from './tokens.js';

/** The valid session of a request. Never sent to a client. */
export interface ActiveSession {
  id: string;
  /** `null` for a pre-session: anonymous, or a sign-in that still needs its second factor. */
  userId: string | null;
  /** The cookie value, needed to derive the CSRF token. */
  token: string;
  csrfTokenHash: Buffer;
}

/** What a signed-in session records about its start (session list S15, ADR 0012, ADR 0024). */
export interface SignedInStart {
  userId: string;
  authMethod: AuthMethod;
  /** When the second factor was checked for this sign-in, or `null`. */
  mfaVerifiedAt: Date | null;
  /** The user typed the password for this session: sets `reauthenticated_at`. */
  passwordConfirmed: boolean;
  /** The `User-Agent` header as sent; stored shortened (`shortUserAgent`). */
  userAgent: unknown;
}

export type { PendingPurpose };

/** A sign-in with the right password that still needs its second factor (ADR 0024). */
export interface PendingSignIn {
  sessionId: string;
  userId: string;
}

/** How many codes one pending sign-in may try; a right one ends it anyway. */
export const MAX_PENDING_ATTEMPTS = 5;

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
    private readonly policy: MfaPolicyService,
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

  /** Creates an anonymous pre-session; it records nothing about the client. */
  startAnonymous(): Promise<StartedSession> {
    const now = this.clock.now();
    return this.insert({ userId: null, ...newSessionTimes(now, 'anonymous') }, now);
  }

  /** Creates a session for a user. Only `SignInCompletionService` calls this (ADR 0024). */
  startSignedIn(start: SignedInStart, manager: EntityManager): Promise<StartedSession> {
    const now = this.clock.now();
    return this.insert(
      {
        userId: start.userId,
        authMethod: start.authMethod,
        mfaVerifiedAt: start.mfaVerifiedAt,
        reauthenticatedAt: start.passwordConfirmed ? now : null,
        userAgent: shortUserAgent(start.userAgent),
        ...newSessionTimes(now, 'signedIn'),
      },
      now,
      manager,
    );
  }

  /**
   * Creates a pending sign-in: a pre-session (`user_id` null) that names the user and what is
   * missing. Only `SignInCompletionService` calls this (ADR 0024).
   */
  startPending(
    pending: { userId: string; purpose: PendingPurpose },
    manager: EntityManager,
  ): Promise<StartedSession> {
    const now = this.clock.now();
    return this.insert(
      {
        userId: null,
        pendingUserId: pending.userId,
        pendingPurpose: pending.purpose,
        ...newSessionTimes(now, 'pending'),
      },
      now,
      manager,
    );
  }

  /**
   * The request's pending sign-in with this purpose, or `null`. Deliberately not part of
   * `ActiveSession`: nothing but the MFA endpoints can mistake it for a signed-in user.
   */
  async pendingSignIn(request: Request, purpose: PendingPurpose): Promise<PendingSignIn | null> {
    const session = await this.current(request);
    if (session === null || session.userId !== null) return null;
    const row = await this.dataSource.manager.findOneBy(UserSession, { id: session.id });
    if (row === null || row.pendingUserId === null || row.pendingPurpose !== purpose) return null;
    return { sessionId: row.id, userId: row.pendingUserId };
  }

  /**
   * Takes one of the pending sign-in's attempts **before** a code is checked, so simultaneous
   * requests cannot try more than allowed. Returns how many are left, or `null` if there was none.
   */
  async claimPendingAttempt(sessionId: string): Promise<number | null> {
    const [rows] = (await this.dataSource.query(
      `UPDATE user_session SET pending_attempts = pending_attempts + 1
        WHERE id = $1 AND pending_user_id IS NOT NULL AND pending_attempts < $2
        RETURNING pending_attempts`,
      [sessionId, MAX_PENDING_ATTEMPTS],
    )) as [{ pending_attempts: number }[], number];
    const [row] = rows;
    return row === undefined ? null : MAX_PENDING_ATTEMPTS - row.pending_attempts;
  }

  /** Ends a pending sign-in; false if it was already gone. */
  async endPending(sessionId: string, manager: EntityManager): Promise<boolean> {
    const result = await manager.delete(UserSession, {
      id: sessionId,
      pendingUserId: Not(IsNull()),
    });
    return result.affected === 1;
  }

  /** Whether a session has not been ended since the guard looked it up. */
  isSignedIn(session: { id: string; userId: string }, manager: EntityManager): Promise<boolean> {
    return manager.existsBy(UserSession, { id: session.id, userId: session.userId });
  }

  /**
   * How many signed-in sessions of a user a request would find valid, by the rules of the lookup:
   * none of a deactivated account, no expired one and none without a second factor that is required.
   */
  async countSignedIn(userId: string): Promise<number> {
    const rows = await this.unlessDeactivated('session.user_id = :userId', { userId }).getMany();
    const now = this.clock.now();
    return rows.filter((row) => !this.hasEnded(row, now)).length;
  }

  /**
   * Replaces a signed-in session with a new one for the same user (password change, set-up of the
   * second factor): new token and lifetime, the same sign-in method. What `changes` does not name
   * stays as it was.
   */
  async rotate(
    session: { id: string },
    request: Request,
    manager: EntityManager,
    changes: { passwordConfirmed?: true; mfaVerifiedAt?: Date },
  ): Promise<StartedSession> {
    // Locked first, like every deletion of a session does before it reaches what belongs to it.
    const row = await manager.findOne(UserSession, {
      where: { id: session.id },
      lock: { mode: 'pessimistic_write' },
    });
    // Ended by a concurrent request (sign-out elsewhere): there is nothing left to continue.
    if (row === null || row.userId === null) {
      throw new ApiException(401, ErrorCode.UNAUTHENTICATED);
    }
    const now = this.clock.now();
    const next = await this.insert(
      {
        userId: row.userId,
        authMethod: row.authMethod,
        mfaVerifiedAt: changes.mfaVerifiedAt ?? row.mfaVerifiedAt,
        reauthenticatedAt: changes.passwordConfirmed === true ? now : row.reauthenticatedAt,
        userAgent: shortUserAgent(request.headers['user-agent']),
        ...newSessionTimes(now, 'signedIn'),
      },
      now,
      manager,
    );
    // The device stays signed in, so it keeps its Web Push; ending the old session deletes the rest.
    await manager.update(PushSubscription, { sessionId: row.id }, { sessionId: next.id });
    await this.end(row.id, manager);
    return next;
  }

  async end(sessionId: string, manager?: EntityManager): Promise<void> {
    await (manager ?? this.dataSource.manager).delete(UserSession, { id: sessionId });
  }

  /**
   * Ends every session of a user – after a password reset – or every one except `keepSessionId`
   * (sign out everywhere else), and every pending sign-in. Returns how many signed-in sessions
   * ended.
   */
  endAllOfUser(
    userId: string,
    manager?: EntityManager,
    keepSessionId: string | null = null,
  ): Promise<number> {
    return endSessionsOfUser(userId, manager ?? this.dataSource.manager, keepSessionId);
  }

  /** Makes `session` the current one of `request` (after a sign-in replaced the old one). */
  replaceCurrent(request: Request, session: ActiveSession | null): void {
    this.perRequest.set(request, Promise.resolve(session));
  }

  /**
   * After the user turned the second factor off: their sessions no longer count as checked, and
   * sign-ins that wait for a code end.
   */
  async forgetSecondFactor(userId: string, manager: EntityManager): Promise<void> {
    await manager.delete(UserSession, { pendingUserId: userId });
    await manager.update(UserSession, { userId }, { mfaVerifiedAt: null });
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

  /** Writes a session with a new token – never one the client chose. */
  private async insert(
    fields: Pick<UserSession, 'userId'> & SessionTimes & Partial<UserSession>,
    now: Date,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<StartedSession> {
    const token = newSessionToken();
    const row: UserSession = {
      authMethod: null,
      mfaVerifiedAt: null,
      reauthenticatedAt: null,
      userAgent: null,
      pendingUserId: null,
      pendingPurpose: null,
      pendingAttempts: 0,
      ...fields,
      id: uuidv7(now),
      publicId: randomUUID(),
      tokenHash: sha256(token),
      csrfTokenHash: sha256(deriveCsrfToken(token)),
    };
    await manager.insert(UserSession, row);
    return {
      id: row.id,
      userId: row.userId,
      token,
      csrfTokenHash: row.csrfTokenHash,
      absoluteExpiresAt: row.absoluteExpiresAt,
    };
  }

  private async lookUp(token: string | undefined): Promise<ActiveSession | null> {
    if (token === undefined) return null;
    const sessions = this.dataSource.getRepository(UserSession);
    const row = await this.unlessDeactivated('session.token_hash = :tokenHash', {
      tokenHash: sha256(token),
    }).getOne();
    if (row === null) return null;
    const now = this.clock.now();
    if (this.hasEnded(row, now)) {
      await sessions.delete({ id: row.id });
      return null;
    }
    const touched = touchedTimes(row, now, row.userId !== null);
    if (touched !== null) await sessions.update({ id: row.id }, touched);
    return { id: row.id, userId: row.userId, token, csrfTokenHash: row.csrfTokenHash };
  }

  /**
   * Sessions, but none of a deactivated account: deactivating ends them, and one that is still there
   * counts for nothing, nor does a sign-in that waits for its second factor (ADR 0030).
   */
  private unlessDeactivated(condition: string, parameters: Record<string, unknown>) {
    return this.dataSource
      .getRepository(UserSession)
      .createQueryBuilder('session')
      .where(condition, parameters)
      .andWhere(
        `NOT EXISTS (SELECT 1 FROM app_user u
                      WHERE u.id = COALESCE(session.user_id, session.pending_user_id)
                        AND u.deactivated_at IS NOT NULL)`,
      );
  }

  /** Checked on every request, so `AUTH_LOCAL_MFA=required` also ends sessions from before it. */
  private hasEnded(session: UserSession, now: Date): boolean {
    return isExpired(session, now) || lacksSecondFactor(session, this.policy.local);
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
