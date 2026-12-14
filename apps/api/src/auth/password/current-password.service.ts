import { ErrorCode } from '@fintrack/shared';
import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { ApiException } from '../../http/api-exception.js';
import { AppUser, storedPasswordOf } from '../../identity/app-user.entity.js';
import { type RateLimitCheck, RateLimiter, perAddress } from '../rate-limit/rate-limiter.js';
import { RATE_LIMITS } from '../rate-limit/rate-limits.js';
import { PasswordHasher } from './password-hasher.js';

const accountChecks = (userId: string): RateLimitCheck[] => [
  { limit: RATE_LIMITS.passwordChangeAccount, subject: userId },
];

/**
 * Asks a signed-in user for the current password again, before a change that a stolen session must
 * not be able to make. Every such change shares one limit per account, so trying passwords at
 * several endpoints gains nothing.
 */
@Injectable()
export class CurrentPasswordService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly hasher: PasswordHasher,
    private readonly limiter: RateLimiter,
  ) {}

  /**
   * Counts the attempt per address, then per account, and checks the password. An account without a
   * password never has the right one (ADR 0024). The caller reports and audits a wrong one, and
   * calls `clear` after a right one.
   */
  async check(
    userId: string,
    password: string,
    ip: string,
  ): Promise<{ user: AppUser; valid: boolean }> {
    await this.limiter.consume([perAddress(RATE_LIMITS.passwordChangeIp, ip)], ip);
    await this.limiter.consume(accountChecks(userId), ip);
    const user = await this.dataSource.getRepository(AppUser).findOneBy({ id: userId });
    if (user === null) throw new ApiException(401, ErrorCode.UNAUTHENTICATED);
    const { valid } = await this.hasher.verify(storedPasswordOf(user), password);
    return { user, valid };
  }

  /** Clears the account's counter after a right password. */
  clear(userId: string, manager?: EntityManager): Promise<void> {
    return this.limiter.reset(accountChecks(userId), manager);
  }
}
