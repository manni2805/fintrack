import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { APP_CONFIG, type AppConfig, knownPepperIds } from '../../config/app-config.js';

/**
 * Start-up report of the second factor (ADR 0024): how many users have an authenticator whose secret
 * was encrypted with a pepper that is neither the current nor the previous one. Their codes are
 * refused until the operator brings the pepper back or removes the factor. A count only, never ids
 * or addresses.
 */
@Injectable()
export class TotpStartupCheck implements OnApplicationBootstrap {
  private readonly logger = new Logger('SecondFactor');

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly dataSource: DataSource,
  ) {}

  onApplicationBootstrap(): Promise<void> {
    return this.run();
  }

  async run(): Promise<void> {
    const [row] = (await this.dataSource.query(
      `SELECT count(*)::int AS users FROM user_totp
        WHERE confirmed_at IS NOT NULL AND NOT (secret_pepper_id = ANY($1::smallint[]))`,
      [knownPepperIds(this.config.pepper)],
    )) as { users: number }[];
    const users = row?.users ?? 0;
    if (users > 0) {
      this.logger.warn(
        'Users whose authenticator secret uses an unknown pepper id can only sign in with a recovery code, or after the command mfa-reset',
        { users },
      );
    } else {
      this.logger.log('Every authenticator secret uses the current or the previous pepper', {
        users,
      });
    }
  }
}
