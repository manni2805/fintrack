import {
  ErrorCode,
  PUSH_TEST_CLICK_PATH,
  type PushTestResponse,
  renderPushTest,
} from '@fintrack/shared';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { RateLimiter } from '../auth/rate-limit/rate-limiter.js';
import { RATE_LIMITS } from '../auth/rate-limit/rate-limits.js';
import type { SignedInSession } from '../auth/session/auth.guard.js';
import { uuidv7 } from '../common/uuid.js';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { ApiException } from '../http/api-exception.js';
import { mailLanguage } from '../mail/mail-language.js';
import { PushDevices } from './push-devices.service.js';
import { pushPayload } from './push-message.js';

/** The test notification with which a user tries Web Push (S19, ADR 0031). */
@Injectable()
export class PushTestService {
  private readonly logger = new Logger('WebPush');

  constructor(
    private readonly dataSource: DataSource,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly devices: PushDevices,
    private readonly limiter: RateLimiter,
  ) {}

  /**
   * To every device of the user and to nobody else, with a fixed text. The request waits for the
   * push services, so it can say how many took the message. Nothing is stored in the app.
   */
  async send(
    session: SignedInSession,
    ip: string,
    acceptLanguage: string | undefined,
  ): Promise<PushTestResponse> {
    if (this.config.webPush === null) throw new ApiException(409, ErrorCode.PUSH_DISABLED);
    await this.limiter.consume(
      [{ limit: RATE_LIMITS.pushTestAccount, subject: session.userId }],
      ip,
    );
    const devices = await this.devices.ofUser(session.userId);
    if (devices.length === 0) return { devices: 0, accepted: 0 };
    const [preferences] = (await this.dataSource.query(
      'SELECT language_code AS language FROM user_preferences WHERE user_id = $1',
      [session.userId],
    )) as { language: string | null }[];
    const language = mailLanguage(preferences?.language, acceptLanguage);
    const payload = pushPayload(renderPushTest(language), {
      id: null,
      tag: uuidv7(new Date()),
      language,
      path: PUSH_TEST_CLICK_PATH,
    });
    const outcomes = await Promise.all(devices.map((device) => this.devices.send(device, payload)));
    const accepted = outcomes.filter(({ result }) => result === 'accepted').length;
    const reasons = outcomes.flatMap((outcome) =>
      outcome.result === 'failed' ? [outcome.reason] : [],
    );
    this.logger.log('Web Push test', { devices: devices.length, accepted, reasons });
    return { devices: devices.length, accepted };
  }
}
