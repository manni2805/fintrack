import { type DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AccountModule } from './account/account.module.js';
import { AuthModule } from './auth/auth.module.js';
import { SessionTokenCheck } from './auth/csrf/session-token.check.js';
import { AuthGuard } from './auth/session/auth.guard.js';
import { ClockModule } from './common/clock.module.js';
import type { AppConfig } from './config/app-config.js';
import { ConfigModule } from './config/config.module.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthController } from './health/health.controller.js';
import {
  CrossSiteRequestGuard,
  SYNCHRONIZER_TOKEN_CHECK,
} from './http/cross-site-request.guard.js';
import { rateLimitOptions } from './http/rate-limit.js';
import { InstanceModule } from './instance/instance.module.js';
import { InvitationsModule } from './invitations/invitations.module.js';

@Module({})
export class AppModule {
  /** The whole API for a validated configuration (main.ts reads it from the environment). */
  static register(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.register(config),
        ClockModule,
        DatabaseModule,
        ThrottlerModule.forRoot(rateLimitOptions),
        AuthModule,
        InstanceModule,
        InvitationsModule,
        AccountModule,
      ],
      controllers: [HealthController],
      providers: [
        // Global guards run in this order for every route: the global rate limit, the session
        // (401 for routes that need a signed-in user), then origin and CSRF token.
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_GUARD, useExisting: AuthGuard },
        { provide: APP_GUARD, useClass: CrossSiteRequestGuard },
        { provide: SYNCHRONIZER_TOKEN_CHECK, useExisting: SessionTokenCheck },
      ],
    };
  }
}
