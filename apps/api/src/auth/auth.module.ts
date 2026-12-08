import { Module } from '@nestjs/common';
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
import { AuthGuard } from './session/auth.guard.js';
import { SecurityCleanup } from './session/security-cleanup.js';
import { SessionService } from './session/session.service.js';

/** Passwords, sessions, CSRF and sign-in (ADR 0012). */
@Module({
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
    SecurityCleanup,
  ],
  exports: [PasswordHasher, COMMON_PASSWORDS, SessionService, SessionTokenCheck, AuthGuard],
})
export class AuthModule {}
