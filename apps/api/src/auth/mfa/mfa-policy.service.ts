import type { LocalMfaPolicy } from '@fintrack/shared';
import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';

/**
 * Whether local accounts need a second factor (ADR 0024). The one place that knows where the answer
 * comes from: today `AUTH_LOCAL_MFA`, read at every start and never stored. An admin page may add a
 * stored value later; the variable then still wins.
 */
@Injectable()
export class MfaPolicyService {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  get local(): LocalMfaPolicy {
    return this.config.localMfa;
  }
}
