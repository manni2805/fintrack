import { Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import {
  BUNDLED_COMMON_PASSWORDS_FILE,
  COMMON_PASSWORDS,
  loadCommonPasswords,
} from './password/common-passwords.js';
import { PasswordHasher } from './password/password-hasher.js';
import { PasswordStartupCheck } from './password/password-startup-check.js';

/** Passwords, sessions, CSRF and sign-in (ADR 0012). */
@Module({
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
  ],
  exports: [PasswordHasher, COMMON_PASSWORDS],
})
export class AuthModule {}
