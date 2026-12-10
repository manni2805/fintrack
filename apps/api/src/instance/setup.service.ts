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
import {
  SessionService,
  type StartedSession,
  passwordSession,
} from '../auth/session/session.service.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { ApiException } from '../http/api-exception.js';
import { clientAddress } from '../http/client-address.js';
import { insertAccount } from '../identity/new-account.js';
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
      const { userId } = await insertAccount(
        manager,
        {
          name: dto.name,
          email: dto.email,
          password: stored,
          language: dto.language,
          isInstanceAdmin: true,
        },
        now,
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
      return this.sessions.start(userId, manager, passwordSession(request));
    });
  }
}
