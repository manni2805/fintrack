import { ErrorCode, type Language } from '@fintrack/shared';
import { Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { DataSource } from 'typeorm';
import { AuditService, type SignInFailure } from '../audit/audit.service.js';
import {
  MEMBERSHIP_COLUMNS,
  type MembershipRow,
  membershipOf,
} from '../households/access/household-access.js';
import { ApiException } from '../http/api-exception.js';
import { clientAddress } from '../http/client-address.js';
import { AppUser, storedPasswordOf } from '../identity/app-user.entity.js';
import { isAdministrator } from '../instance/administrator.js';
import type { LoginRequestDto } from './dto/login-request.dto.js';
import type { MeHouseholdDto, MeResponseDto } from './dto/me-response.dto.js';
import { PasswordHasher, type VerifyResult } from './password/password-hasher.js';
import { RateLimiter, perAddress } from './rate-limit/rate-limiter.js';
import { RATE_LIMITS } from './rate-limit/rate-limits.js';
import type { SignedInSession } from './session/auth.guard.js';
import { SessionService } from './session/session.service.js';
import { lockUserWithPassword, requireUser } from './sign-in/lock-user.js';
import {
  SignInCompletionService,
  type SignInResult,
} from './sign-in/sign-in-completion.service.js';
import { signInAccountChecks } from './sign-in/sign-in-limits.js';

const invalidCredentials = () => new ApiException(401, ErrorCode.INVALID_CREDENTIALS);
const accountDeactivated = () => new ApiException(403, ErrorCode.ACCOUNT_DEACTIVATED);

const failureReason = (result: VerifyResult): SignInFailure => {
  if (result.noPassword === true) return 'no_password';
  return result.unknownPepper === true ? 'unknown_pepper' : 'wrong_password';
};

/** Sign-in, sign-out and the current user (ADR 0012). */
@Injectable()
export class AuthService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly hasher: PasswordHasher,
    private readonly sessions: SessionService,
    private readonly signIn: SignInCompletionService,
    private readonly limiter: RateLimiter,
    private readonly audit: AuditService,
  ) {}

  /**
   * Checks e-mail and password and completes the sign-in (`SignInCompletionService`). Unknown or
   * malformed address, wrong password, an account without a password and a hash of an unknown
   * pepper all answer 401 INVALID_CREDENTIALS after the same amount of hashing work, and so does a
   * password that was replaced while it was checked. Rate-limited per client address first, then
   * per account; an attempt refused for its address does not count for the account.
   *
   * Only the right password learns that the account is deactivated (403 ACCOUNT_DEACTIVATED), before
   * the second factor. That is read under the lock of the user, so a deactivation at the same moment
   * wins; the attempt stays counted.
   */
  async login(dto: LoginRequestDto, request: Request): Promise<SignInResult> {
    const ip = clientAddress(request);
    await this.limiter.consume([perAddress(RATE_LIMITS.signInIp, ip)], ip);
    await this.limiter.consume(signInAccountChecks(dto.email, ip), ip);

    const user = await this.findByEmail(dto.email);
    if (user === null) {
      await this.hasher.verifyDummy(dto.password);
      await this.recordFailure('unknown_account', null, ip);
      throw invalidCredentials();
    }
    const stored = storedPasswordOf(user);
    const result = await this.hasher.verify(stored, dto.password);
    if (!result.valid) {
      await this.recordFailure(failureReason(result), user.id, ip);
      throw invalidCredentials();
    }

    if (stored !== null && result.needsRehash && user.deactivatedAt === null) {
      await this.rehash(user, stored.pepperId, dto.password);
    }

    const outcome = await this.dataSource.transaction(async (manager) => {
      const locked = await lockUserWithPassword(user.id, user.passwordChangedAt, manager);
      if (locked === null) return 'wrong_password';
      if (locked.deactivated) return 'deactivated';
      return this.signIn.complete({ user, method: 'password', request }, manager);
    });
    if (typeof outcome !== 'string') return outcome;
    await this.recordFailure(outcome, user.id, ip);
    throw outcome === 'deactivated' ? accountDeactivated() : invalidCredentials();
  }

  /**
   * The account with this address, as typed and normalised. PostgreSQL refuses a text with NUL, so
   * no account has such an address; it is unknown like any other.
   */
  private async findByEmail(email: string): Promise<AppUser | null> {
    if (email.includes('\0')) return null;
    return this.dataSource
      .getRepository(AppUser)
      .createQueryBuilder('user')
      .where('user.email = CAST(:email AS citext)', { email })
      .getOne();
  }

  /** Stores the right password with the current pepper and parameters, unless it was replaced. */
  private async rehash(user: AppUser, oldPepperId: number, password: string): Promise<void> {
    const { hash, pepperId } = await this.hasher.hash(password);
    await this.dataSource.transaction(async (manager) => {
      if ((await lockUserWithPassword(user.id, user.passwordChangedAt, manager)) === null) return;
      await manager
        .getRepository(AppUser)
        .update({ id: user.id }, { passwordHash: hash, passwordPepperId: pepperId });
      await this.audit.record(
        {
          action: 'auth.password.rehashed',
          actorUserId: user.id,
          target: { type: 'app_user', id: user.id },
          meta: { reason: oldPepperId === pepperId ? 'parameters' : 'pepper' },
        },
        manager,
      );
    });
  }

  /** Ends the signed-in session and records the sign-out. */
  async logout(session: SignedInSession, request: Request): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await requireUser(session.userId, manager);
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
      `SELECT u.id, u.name, u.email,
              p.theme, p.accent, p.palette, p.language_code, p.active_household_id
         FROM app_user u
         LEFT JOIN user_preferences p ON p.user_id = u.id
        WHERE u.id = $1`,
      [userId],
    )) as MeRow[];
    if (user === undefined) throw new ApiException(401, ErrorCode.UNAUTHENTICATED);

    const rows = (await this.dataSource.query(
      `SELECT h.id, h.name, h.time_zone, ${MEMBERSHIP_COLUMNS}
         FROM household_member m
         JOIN household h ON h.id = m.household_id
        WHERE m.user_id = $1
        ORDER BY h.is_private DESC, h.created_at, h.id`,
      [userId],
    )) as HouseholdRow[];
    const households = rows.map((row): MeHouseholdDto => ({
      id: row.id,
      name: row.name,
      isPrivate: row.is_private,
      role: row.role,
      canEdit: row.can_edit,
      timeZone: row.time_zone,
    }));

    // The stored choice only while the user is still a member; otherwise the private household.
    const active =
      rows.find((row) => row.id === user.active_household_id) ??
      rows.find((row) => row.is_private) ??
      rows[0];

    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        isInstanceAdmin: await isAdministrator(userId, this.dataSource.manager),
      },
      preferences: {
        theme: user.theme ?? 'system',
        accent: user.accent ?? 'petrol',
        palette: user.palette ?? 'standard',
        language: user.language_code,
      },
      households,
      activeHouseholdId: active?.id ?? null,
      activeMembership: active ? { householdId: active.id, ...membershipOf(active) } : null,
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
  theme: MeResponseDto['preferences']['theme'] | null;
  accent: MeResponseDto['preferences']['accent'] | null;
  palette: MeResponseDto['preferences']['palette'] | null;
  language_code: Language | null;
  active_household_id: string | null;
}

interface HouseholdRow extends MembershipRow {
  id: string;
  name: string | null;
  time_zone: string;
}
