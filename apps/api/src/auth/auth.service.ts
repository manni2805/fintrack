import { ErrorCode, type Language } from '@fintrack/shared';
import { Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { DataSource } from 'typeorm';
import { AuditService, type SignInFailure } from '../audit/audit.service.js';
import { ApiException } from '../http/api-exception.js';
import { clientAddress } from '../http/client-address.js';
import { AppUser } from '../identity/app-user.entity.js';
import type { LoginRequestDto } from './dto/login-request.dto.js';
import type { MeHouseholdDto, MeResponseDto } from './dto/me-response.dto.js';
import { PasswordHasher } from './password/password-hasher.js';
import { type RateLimitCheck, RateLimiter, perAddress } from './rate-limit/rate-limiter.js';
import { RATE_LIMITS, addressSubject } from './rate-limit/rate-limits.js';
import type { SignedInSession } from './session/auth.guard.js';
import { SessionService, type StartedSession, passwordSession } from './session/session.service.js';

const invalidCredentials = () => new ApiException(401, ErrorCode.INVALID_CREDENTIALS);

/**
 * The per-account sign-in limits for an e-mail address as typed (lower-case, like the citext
 * column): the tiers per account and client address, and the limit per account from everywhere.
 */
const accountChecks = (email: string, ip: string): RateLimitCheck[] => {
  const account = email.toLowerCase();
  const fromAddress = `${account}\u0000${addressSubject(ip)}`;
  return [
    ...RATE_LIMITS.signInAccountIp.map((limit) => ({ limit, subject: fromAddress })),
    { limit: RATE_LIMITS.signInAccount, subject: account },
  ];
};

/** Sign-in, sign-out and the current user (ADR 0012). */
@Injectable()
export class AuthService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly hasher: PasswordHasher,
    private readonly sessions: SessionService,
    private readonly limiter: RateLimiter,
    private readonly audit: AuditService,
  ) {}

  /**
   * Checks e-mail and password and starts a new session; the request's previous session (usually
   * the pre-session) ends. Unknown address, wrong password and a hash of an unknown pepper all
   * answer 401 INVALID_CREDENTIALS after the same amount of hashing work. Rate-limited per client
   * address first, then per account; an attempt refused for its address does not count for the
   * account.
   */
  async login(dto: LoginRequestDto, request: Request): Promise<StartedSession> {
    const ip = clientAddress(request);
    await this.limiter.consume([perAddress(RATE_LIMITS.signInIp, ip)], ip);
    const account = accountChecks(dto.email, ip);
    await this.limiter.consume(account, ip);

    const user = await this.dataSource
      .getRepository(AppUser)
      .createQueryBuilder('user')
      .where('user.email = CAST(:email AS citext)', { email: dto.email })
      .getOne();
    if (user === null) {
      await this.hasher.verifyDummy(dto.password);
      await this.recordFailure('unknown_account', null, ip);
      throw invalidCredentials();
    }
    const stored = { hash: user.passwordHash, pepperId: user.passwordPepperId };
    const result = await this.hasher.verify(stored, dto.password);
    if (!result.valid) {
      await this.recordFailure(
        result.unknownPepper === true ? 'unknown_pepper' : 'wrong_password',
        user.id,
        ip,
      );
      throw invalidCredentials();
    }

    if (result.needsRehash) {
      const rehashed = await this.hasher.hash(dto.password);
      await this.dataSource.transaction(async (manager) => {
        await manager
          .getRepository(AppUser)
          .update(
            { id: user.id },
            { passwordHash: rehashed.hash, passwordPepperId: rehashed.pepperId },
          );
        await this.audit.record(
          {
            action: 'auth.password.rehashed',
            actorUserId: user.id,
            target: { type: 'app_user', id: user.id },
            meta: { reason: stored.pepperId === rehashed.pepperId ? 'parameters' : 'pepper' },
          },
          manager,
        );
      });
    }

    const previous = await this.sessions.current(request);
    return this.dataSource.transaction(async (manager) => {
      if (previous !== null) await this.sessions.end(previous.id, manager);
      await this.limiter.reset(account, manager);
      await this.audit.record(
        { action: 'auth.signIn.succeeded', actorUserId: user.id, meta: { ip } },
        manager,
      );
      return this.sessions.start(user.id, manager, passwordSession(request));
    });
  }

  /** Ends the signed-in session and records the sign-out. */
  async logout(session: SignedInSession, request: Request): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await this.sessions.end(session.id, manager);
      await this.audit.record(
        {
          action: 'auth.signOut',
          actorUserId: session.userId,
          meta: { ip: clientAddress(request) },
        },
        manager,
      );
    });
  }

  /** The signed-in user with preferences and households; only the user's own data. */
  async me(userId: string): Promise<MeResponseDto> {
    const [user] = (await this.dataSource.query(
      `SELECT u.id, u.name, u.email, u.is_instance_admin,
              p.theme, p.accent, p.palette, p.language_code, p.active_household_id
         FROM app_user u
         LEFT JOIN user_preferences p ON p.user_id = u.id
        WHERE u.id = $1`,
      [userId],
    )) as MeRow[];
    if (user === undefined) throw new ApiException(401, ErrorCode.UNAUTHENTICATED);

    const households = (
      (await this.dataSource.query(
        `SELECT h.id, h.name, h.is_private, m.role, m.can_edit
           FROM household_member m
           JOIN household h ON h.id = m.household_id
          WHERE m.user_id = $1
          ORDER BY h.is_private DESC, h.created_at, h.id`,
        [userId],
      )) as HouseholdRow[]
    ).map((row): MeHouseholdDto => ({
      id: row.id,
      name: row.name,
      isPrivate: row.is_private,
      role: row.role,
      canEdit: row.can_edit,
    }));

    // The stored choice only while the user is still a member; otherwise the private household.
    const active =
      households.find((household) => household.id === user.active_household_id) ??
      households.find((household) => household.isPrivate) ??
      households[0];

    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        isInstanceAdmin: user.is_instance_admin,
      },
      preferences: {
        theme: user.theme ?? 'system',
        accent: user.accent ?? 'petrol',
        palette: user.palette ?? 'standard',
        language: user.language_code,
      },
      households,
      activeHouseholdId: active?.id ?? null,
    };
  }
  /** A failed sign-in for the audit log: the account if known, never the address typed. */
  private recordFailure(reason: SignInFailure, userId: string | null, ip: string): Promise<void> {
    return this.audit.record({
      action: 'auth.signIn.failed',
      target: userId === null ? null : { type: 'app_user', id: userId },
      meta: { reason, ip },
    });
  }
}

interface MeRow {
  id: string;
  name: string;
  email: string;
  is_instance_admin: boolean;
  theme: MeResponseDto['preferences']['theme'] | null;
  accent: MeResponseDto['preferences']['accent'] | null;
  palette: MeResponseDto['preferences']['palette'] | null;
  language_code: Language | null;
  active_household_id: string | null;
}

interface HouseholdRow {
  id: string;
  name: string | null;
  is_private: boolean;
  role: MeHouseholdDto['role'];
  can_edit: boolean;
}
