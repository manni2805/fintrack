import { type DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AccountModule } from './account/account.module.js';
import { AccountsModule } from './accounts/accounts.module.js';
import { AdminModule } from './admin/admin.module.js';
import { BanksModule } from './banks/banks.module.js';
import { BookingsModule } from './bookings/bookings.module.js';
import { AuthModule } from './auth/auth.module.js';
import { SessionTokenCheck } from './auth/csrf/session-token.check.js';
import { AuthGuard } from './auth/session/auth.guard.js';
import { ClockModule } from './common/clock.module.js';
import type { AppConfig } from './config/app-config.js';
import { ConfigModule } from './config/config.module.js';
import { DatabaseModule } from './database/database.module.js';
import { ExemptionModule } from './exemption/exemption.module.js';
import { GoalsModule } from './goals/goals.module.js';
import { HealthController } from './health/health.controller.js';
import { HouseholdAccessModule } from './households/access/household-access.module.js';
import { HouseholdGuard } from './households/access/household.guard.js';
import { RecordGuard } from './households/access/record.guard.js';
import { HouseholdsModule } from './households/households.module.js';
import {
  CrossSiteRequestGuard,
  SYNCHRONIZER_TOKEN_CHECK,
} from './http/cross-site-request.guard.js';
import { rateLimitOptions } from './http/rate-limit.js';
import { InstanceModule } from './instance/instance.module.js';
import { InvitationsModule } from './invitations/invitations.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { OverviewModule } from './overview/overview.module.js';
import { PushModule } from './push/push.module.js';
import { RatesModule } from './rates/rates.module.js';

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
        HouseholdAccessModule,
        InstanceModule,
        HouseholdsModule,
        InvitationsModule,
        AccountModule,
        AccountsModule,
        BanksModule,
        GoalsModule,
        BookingsModule,
        RatesModule,
        NotificationsModule,
        PushModule,
        OverviewModule,
        ExemptionModule,
        AdminModule,
      ],
      controllers: [HealthController],
      providers: [
        // Global guards run in this order for every route: the global rate limit, the session
        // (401 for routes that need a signed-in user), origin and CSRF token, then the household
        // of routes with :hid and the record of short paths with :id (404 for non-members, 403 for
        // forbidden actions; ADR 0011).
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_GUARD, useExisting: AuthGuard },
        { provide: APP_GUARD, useClass: CrossSiteRequestGuard },
        { provide: APP_GUARD, useExisting: HouseholdGuard },
        { provide: APP_GUARD, useExisting: RecordGuard },
        { provide: SYNCHRONIZER_TOKEN_CHECK, useExisting: SessionTokenCheck },
      ],
    };
  }
}
