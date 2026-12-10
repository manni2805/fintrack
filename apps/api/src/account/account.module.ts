import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { InstanceModule } from '../instance/instance.module.js';
import { InvitationsModule } from '../invitations/invitations.module.js';
import { RegistrationController } from './registration.controller.js';
import { RegistrationService } from './registration.service.js';

/** The user's own account: sign-up (ADR 0010). */
@Module({
  imports: [AuditModule, AuthModule, InstanceModule, InvitationsModule],
  controllers: [RegistrationController],
  providers: [RegistrationService],
})
export class AccountModule {}
