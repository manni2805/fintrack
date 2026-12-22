import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { InstanceModule } from '../instance/instance.module.js';
import { MailModule } from '../mail/mail.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { HouseholdAccessModule } from './access/household-access.module.js';
import { HouseholdInvitationsController } from './household-invitations.controller.js';
import { HouseholdInvitationsService } from './household-invitations.service.js';
import { HouseholdsController } from './households.controller.js';
import { HouseholdsService } from './households.service.js';
import { InvitationRevocation } from './invitation-revocation.service.js';
import { MembersController } from './members.controller.js';
import { MembersService } from './members.service.js';
import { MembershipEnding } from './membership-ending.service.js';

/** Shared households, their members and invitations (ADR 0011, ADR 0010). */
@Module({
  imports: [
    AuditModule,
    AuthModule,
    HouseholdAccessModule,
    InstanceModule,
    MailModule,
    NotificationsModule,
  ],
  controllers: [HouseholdsController, MembersController, HouseholdInvitationsController],
  providers: [
    HouseholdsService,
    MembersService,
    MembershipEnding,
    InvitationRevocation,
    HouseholdInvitationsService,
  ],
  exports: [HouseholdsService, MembershipEnding, HouseholdInvitationsService],
})
export class HouseholdsModule {}
