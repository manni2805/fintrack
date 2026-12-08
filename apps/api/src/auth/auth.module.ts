import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { SessionTokenCheck } from './csrf/session-token.check.js';
import {
  BUNDLED_COMMON_PASSWORDS_FILE,
  COMMON_PASSWORDS,
  loadCommonPasswords,
} from './password/common-passwords.js';
import { PasswordHasher } from './password/password-hasher.js';
import { PasswordStartupCheck } from './password/password-startup-check.js';
import { RateLimiter } from './rate-limit/rate-limiter.js';
import { AuthGuard } from './session/auth.guard.js';
import { SecurityCleanup } from './session/security-cleanup.js';
import { SessionService } from './session/session.service.js';

/** Passwords, sessions, CSRF, sign-in and its rate limits (ADR 0012). */
@Module({
  imports: [AuditModule],
  controllers: [AuthController],
  providers: [
    {
      provide: PasswordHasher,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => new PasswordHasher(config.pepper),
    },
    {
      provide: COMMON_PASSWORDS,
      useFactory: () => loadCommonPasswords(BUNDLED_COMMON_PASSWORDS_FILE),
    },
    PasswordStartupCheck,
    AuthService,
    SessionService,
    SessionTokenCheck,
    AuthGuard,
    RateLimiter,
    SecurityCleanup,
  ],
  exports: [
    PasswordHasher,
    COMMON_PASSWORDS,
    SessionService,
    SessionTokenCheck,
    AuthGuard,
    RateLimiter,
  ],
})
export class AuthModule {}
