import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { HouseholdsModule } from '../households/households.module.js';
import { InstanceModule } from '../instance/instance.module.js';
import { AppInvitationService } from './app-invitation.service.js';
import { InvitationsController } from './invitations.controller.js';

/**
 * App invitations and the invitation preview (ADR 0010). Household invitations join this module
 * with the households slice.
 */
@Module({
  imports: [AuditModule, AuthModule, HouseholdsModule, InstanceModule],
  controllers: [InvitationsController],
  providers: [AppInvitationService],
  exports: [AppInvitationService],
})
export class InvitationsModule {}
