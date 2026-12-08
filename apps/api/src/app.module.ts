import { type DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from './auth/auth.module.js';
import type { AppConfig } from './config/app-config.js';
import { ConfigModule } from './config/config.module.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthController } from './health/health.controller.js';
import {
  CrossSiteRequestGuard,
  NoSessionsYetTokenCheck,
  SYNCHRONIZER_TOKEN_CHECK,
} from './http/cross-site-request.guard.js';
import { rateLimitOptions } from './http/rate-limit.js';

@Module({})
export class AppModule {
  /** The whole API for a validated configuration (main.ts reads it from the environment). */
  static register(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.register(config),
        DatabaseModule,
        ThrottlerModule.forRoot(rateLimitOptions),
        AuthModule,
      ],
      controllers: [HealthController],
      providers: [
        // Global guards run in this order for every route.
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_GUARD, useClass: CrossSiteRequestGuard },
        { provide: SYNCHRONIZER_TOKEN_CHECK, useClass: NoSessionsYetTokenCheck },
      ],
    };
  }
}
