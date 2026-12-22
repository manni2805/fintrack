import type { PushPayload } from '@fintrack/shared';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { MfaPolicyService } from '../auth/mfa/mfa-policy.service.js';
import { lacksSecondFactor } from '../auth/sign-in/next-sign-in-step.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import type { AuthMethod } from '../identity/user-session.entity.js';
import { type EncryptedPush, type PushTarget, encryptPush } from './push-message.js';
import { type PushOutcome, PushSender } from './push-sender.service.js';

/** A device that may get messages now. */
export interface PushDevice extends PushTarget {
  id: string;
}

interface DeviceRow extends PushDevice {
  auth_method: AuthMethod | null;
  mfa_verified_at: Date | null;
}

/** Reads the devices of a user and sends to one of them (ADR 0031). */
@Injectable()
export class PushDevices {
  constructor(
    private readonly dataSource: DataSource,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly mfaPolicy: MfaPolicyService,
    private readonly sender: PushSender,
  ) {}

  /**
   * The devices whose session a request would find valid now, by the rules of the session lookup: no
   * deactivated account, no expired session and none without a second factor that is required.
   */
  async ofUser(userId: string): Promise<PushDevice[]> {
    const rows = (await this.dataSource.query(
      `SELECT d.id, d.endpoint, d.p256dh, d.auth, s.auth_method, s.mfa_verified_at
         FROM push_subscription d
         JOIN user_session s ON s.id = d.session_id AND s.user_id = d.user_id
         JOIN app_user u ON u.id = d.user_id AND u.deactivated_at IS NULL
        WHERE d.user_id = $1 AND s.idle_expires_at > $2 AND s.absolute_expires_at > $2
        ORDER BY d.created_at, d.id`,
      [userId, this.clock.now()],
    )) as DeviceRow[];
    return rows.filter(
      (row) =>
        !lacksSecondFactor(
          { authMethod: row.auth_method, mfaVerifiedAt: row.mfa_verified_at },
          this.mfaPolicy.local,
        ),
    );
  }

  /** Encrypts and sends one message. A device that is gone at its push service is deleted. */
  async send(device: PushDevice, payload: PushPayload): Promise<PushOutcome> {
    const { webPush } = this.config;
    if (webPush === null) return { result: 'failed', reason: 'PUSH_DISABLED' };
    let message: EncryptedPush;
    try {
      message = encryptPush(device, payload, webPush);
    } catch {
      return { result: 'failed', reason: 'ENCRYPTION' };
    }
    const outcome = await this.sender.send(device.endpoint, message);
    if (outcome.result === 'gone') {
      // By id: a device that registered again meanwhile has a new one and stays.
      await this.dataSource.query('DELETE FROM push_subscription WHERE id = $1', [device.id]);
    }
    return outcome;
  }
}
