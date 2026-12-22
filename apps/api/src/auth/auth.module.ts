import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { InvitationRetentionModule } from '../invitations/invitation-retention.module.js';
import { BackgroundTasks } from '../common/background-tasks.js';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { MailModule } from '../mail/mail.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { SessionTokenCheck } from './csrf/session-token.check.js';
import { MeMfaController } from './mfa/me-mfa.controller.js';
import { MfaEnrolmentService } from './mfa/mfa-enrolment.service.js';
import { MfaManagementService } from './mfa/mfa-management.service.js';
import { MfaCodeCheck } from './mfa/mfa-code-check.service.js';
import { MfaCodeLimiter } from './mfa/mfa-code-limiter.js';
import { MfaPolicyService } from './mfa/mfa-policy.service.js';
import { MfaSignInController } from './mfa/mfa-sign-in.controller.js';
import { MfaSignInService } from './mfa/mfa-sign-in.service.js';
import { SecondFactorReset } from './mfa/second-factor-reset.service.js';
import { SecondFactorService } from './mfa/second-factor.service.js';
import { TotpStartupCheck } from './mfa/totp-startup-check.js';
import { TotpSecretCipher } from './mfa/totp-secret-cipher.js';
import {
  BUNDLED_COMMON_PASSWORDS_FILE,
  COMMON_PASSWORDS,
  loadCommonPasswords,
} from './password/common-passwords.js';
import { CurrentPasswordService } from './password/current-password.service.js';
import { PasswordChangeService } from './password/password-change.service.js';
import { PasswordForgotService } from './password/password-forgot.service.js';
import { PasswordHasher } from './password/password-hasher.js';
import { PasswordResetLinks } from './password/password-reset-links.js';
import { PasswordResetService } from './password/password-reset.service.js';
import { PasswordStartupCheck } from './password/password-startup-check.js';
import { PasswordController } from './password/password.controller.js';
import { IdentityProof } from './proof/identity-proof.service.js';
import { RateLimiter } from './rate-limit/rate-limiter.js';
import { AuthGuard } from './session/auth.guard.js';
import { SecurityCleanup } from './session/security-cleanup.js';
import { SessionService } from './session/session.service.js';
import { SignInCompletionService } from './sign-in/sign-in-completion.service.js';

/** Passwords, reset links (by mail too), sessions, CSRF, sign-in and its rate limits (ADR 0012). */
@Module({
  imports: [AuditModule, InvitationRetentionModule, MailModule],
  controllers: [AuthController, MeMfaController, MfaSignInController, PasswordController],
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
    {
      provide: TotpSecretCipher,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => new TotpSecretCipher(config.pepper),
    },
    MfaPolicyService,
    SecondFactorService,
    SecondFactorReset,
    MfaCodeLimiter,
    MfaCodeCheck,
    MfaSignInService,
    MfaEnrolmentService,
    MfaManagementService,
    PasswordStartupCheck,
    TotpStartupCheck,
    PasswordResetLinks,
    PasswordResetService,
    PasswordForgotService,
    BackgroundTasks,
    CurrentPasswordService,
    IdentityProof,
    PasswordChangeService,
    AuthService,
    SignInCompletionService,
    SessionService,
    SessionTokenCheck,
    AuthGuard,
    RateLimiter,
    SecurityCleanup,
  ],
  exports: [
    AuthService,
    PasswordHasher,
    COMMON_PASSWORDS,
    PasswordResetLinks,
    MfaPolicyService,
    SecondFactorService,
    SecondFactorReset,
    IdentityProof,
    SignInCompletionService,
    SessionService,
    SessionTokenCheck,
    AuthGuard,
    RateLimiter,
    BackgroundTasks,
  ],
})
export class AuthModule {}
