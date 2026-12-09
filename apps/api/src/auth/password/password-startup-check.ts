import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';
import { COMMON_PASSWORDS, type CommonPasswordCheck } from './common-passwords.js';
import { PasswordHasher } from './password-hasher.js';

/**
 * Start-up report of the password setup (ADR 0012): how many users have a hash made with a pepper
 * that is neither the current nor the previous one – they cannot sign in until their password is
 * reset – and whether the list of common passwords is empty. Counts only, never ids or addresses.
 * It also builds the dummy hash before the first request, so that the first sign-in with an
 * unknown address is not slower than the others.
 */
@Injectable()
export class PasswordStartupCheck implements OnApplicationBootstrap {
  private readonly logger = new Logger('Passwords');

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(COMMON_PASSWORDS) private readonly commonPasswords: CommonPasswordCheck,
    private readonly dataSource: DataSource,
    private readonly hasher: PasswordHasher,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.hasher.verifyDummy('');
    await this.run();
  }

  async run(): Promise<void> {
    const known = [this.config.pepper.id];
    if (this.config.pepper.previous !== null) known.push(this.config.pepper.previous.id);
    const [row] = (await this.dataSource.query(
      'SELECT count(*)::int AS users FROM app_user WHERE NOT (password_pepper_id = ANY($1::smallint[]))',
      [known],
    )) as { users: number }[];
    const users = row?.users ?? 0;
    if (users > 0) {
      this.logger.warn(
        'Users whose password hash uses an unknown pepper id cannot sign in until their password is reset',
        { users },
      );
    } else {
      this.logger.log('Every password hash uses the current or the previous pepper', { users });
    }
    if (this.commonPasswords.size === 0) {
      this.logger.warn(
        'The list of common passwords is empty: new passwords are checked for their length only',
      );
    }
  }
}
