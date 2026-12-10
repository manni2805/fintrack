import { ErrorCode } from '@fintrack/shared';
import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { COMMON_PASSWORDS, type CommonPasswordCheck } from '../auth/password/common-passwords.js';
import { PasswordHasher } from '../auth/password/password-hasher.js';
import { passwordPolicyError } from '../auth/password/password-policy.js';
import { RateLimiter, perAddress } from '../auth/rate-limit/rate-limiter.js';
import { RATE_LIMITS } from '../auth/rate-limit/rate-limits.js';
import { SessionService, type StartedSession } from '../auth/session/session.service.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { uuidv7 } from '../common/uuid.js';
import { ApiException } from '../http/api-exception.js';
import { clientAddress } from '../http/client-address.js';
import type { SetupRequestDto } from './dto/setup-request.dto.js';
import { InstanceSettingsService } from './instance-settings.service.js';

const alreadyCompleted = () => new ApiException(409, ErrorCode.SETUP_ALREADY_COMPLETED);

/** Creating the first user, the instance admin (ADR 0010, A00). */
@Injectable()
export class SetupService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly settings: InstanceSettingsService,
    private readonly hasher: PasswordHasher,
    @Inject(COMMON_PASSWORDS) private readonly commonPasswords: CommonPasswordCheck,
    private readonly sessions: SessionService,
    private readonly limiter: RateLimiter,
    private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * Creates the instance admin with its private household, membership and preferences, records
   * the setup and signs the admin in with a new session – all in one transaction that holds a lock
   * on `instance_settings`, so of two concurrent requests exactly one succeeds. Answers 409
   * SETUP_ALREADY_COMPLETED as soon as any user exists. Rate-limited per client address.
   */
  async setUp(dto: SetupRequestDto, request: Request): Promise<StartedSession> {
    const ip = clientAddress(request);
    await this.limiter.consume([perAddress(RATE_LIMITS.setupIp, ip)], ip);
    // Cheap answers first; the transaction below checks again under the lock.
    if (!(await this.settings.setupRequired())) throw alreadyCompleted();
    const policyError = passwordPolicyError(dto.password, this.commonPasswords);
    if (policyError !== null) {
      throw new ApiException(400, ErrorCode.VALIDATION_FAILED, {}, { password: policyError });
    }
    // Hashing takes a while: before the lock, not while holding it.
    const stored = await this.hasher.hash(dto.password);
    const previous = await this.sessions.current(request);

    return this.dataSource.transaction(async (manager) => {
      await this.settings.ensure(manager);
      await manager.query('SELECT id FROM instance_settings WHERE id = 1 FOR UPDATE');
      if (!(await this.settings.setupRequired(manager))) throw alreadyCompleted();

      const now = this.clock.now();
      const userId = uuidv7(now);
      const householdId = uuidv7(now);
      await manager.query(
        `INSERT INTO app_user (id, name, email, password_hash, password_pepper_id, password_changed_at,
                               is_instance_admin, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, true, $6)`,
        [userId, dto.name, dto.email, stored.hash, stored.pepperId, now],
      );
      // The private household: no name (shown translated), shares everything, cannot be shared.
      await manager.query(
        `INSERT INTO household (id, name, is_private, created_by, created_at)
         VALUES ($1, NULL, true, $2, $3)`,
        [householdId, userId, now],
      );
      await manager.query(
        `INSERT INTO household_member (household_id, user_id, role, can_edit, joined_at)
         VALUES ($1, $2, 'admin', true, $3)`,
        [householdId, userId, now],
      );
      await manager.query(
        `INSERT INTO user_preferences (user_id, active_household_id, language_code, updated_at)
         VALUES ($1, $2, $3, $4)`,
        [userId, householdId, dto.language, now],
      );
      await manager.query(
        `UPDATE instance_settings SET setup_completed_at = $1, updated_at = $1, updated_by = $2
          WHERE id = 1`,
        [now, userId],
      );
      // Rotation: the pre-session that carried the CSRF token ends, a new session begins.
      if (previous !== null) await this.sessions.end(previous.id, manager);
      await this.audit.record(
        { action: 'setup.completed', actorUserId: userId, meta: { ip } },
        manager,
      );
      await this.audit.record(
        { action: 'auth.signIn.succeeded', actorUserId: userId, meta: { ip } },
        manager,
      );
      return this.sessions.start(userId, manager);
    });
  }
}
