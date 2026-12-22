import { Inject, Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { CLOCK, type Clock } from '../common/clock.js';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { InstanceSettings } from './instance-settings.entity.js';

/**
 * "Who may accept a household invitation without an account" (ADR 0010): whether a household
 * invitation may create a new account. The one place for this rule: the sign-up, the preview (A05)
 * and what household admins are told (B20) all ask it.
 */
export function householdInviteAllowsSignup(
  settings: Pick<InstanceSettings, 'registrationMode' | 'householdInviteSignup'>,
): boolean {
  return settings.registrationMode === 'open' || settings.householdInviteSignup;
}

/**
 * The single row of instance settings (ADR 0010). It is created on the first start from
 * `REGISTRATION_MODE` and `HOUSEHOLD_INVITE_SIGNUP`; later starts leave it alone, so the variables
 * then have no effect.
 */
@Injectable()
export class InstanceSettingsService implements OnApplicationBootstrap {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly dataSource: DataSource,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.ensure(this.dataSource.manager);
  }

  /** Creates the row with the initial values if it does not exist yet. */
  async ensure(manager: EntityManager): Promise<void> {
    await manager.query(
      `INSERT INTO instance_settings (id, registration_mode, household_invite_signup, updated_at)
       VALUES (1, $1, $2, $3) ON CONFLICT (id) DO NOTHING`,
      [this.config.registrationMode, this.config.householdInviteSignup, this.clock.now()],
    );
  }

  /** Read anew every time: the administrator changes them while FinTrack runs. */
  async get(manager: EntityManager = this.dataSource.manager): Promise<InstanceSettings> {
    return manager.findOneByOrFail(InstanceSettings, { id: 1 });
  }

  /**
   * True while no user exists and the setup never ran: the instance still needs its admin (A00).
   * Whoever comes first becomes the admin, so the setup never opens again, also if the instance
   * should lose its admin or all of its users.
   */
  async setupRequired(manager: EntityManager = this.dataSource.manager): Promise<boolean> {
    const [row] = (await manager.query(
      `SELECT NOT EXISTS (SELECT 1 FROM app_user)
          AND NOT EXISTS (SELECT 1 FROM instance_settings WHERE setup_completed_at IS NOT NULL)
          AS required`,
    )) as { required: boolean }[];
    return row?.required ?? true;
  }
}
