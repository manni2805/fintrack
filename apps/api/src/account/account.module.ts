import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { HouseholdsModule } from '../households/households.module.js';
import { InstanceModule } from '../instance/instance.module.js';
import { InvitationRetentionModule } from '../invitations/invitation-retention.module.js';
import { InvitationsModule } from '../invitations/invitations.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { AccountDeletionController } from './account-deletion.controller.js';
import { AccountDeletionService } from './account-deletion.service.js';
import { AccountRemoval } from './account-removal.service.js';
import { MeController } from './me.controller.js';
import { ProfileService } from './profile.service.js';
import { RegistrationController } from './registration.controller.js';
import { RegistrationService } from './registration.service.js';
import { SessionsService } from './sessions.service.js';

/** The user's own account: sign-up (ADR 0010), deletion, profile, preferences and sessions. */
@Module({
  imports: [
    AuditModule,
    AuthModule,
    HouseholdsModule,
    InstanceModule,
    InvitationsModule,
    InvitationRetentionModule,
    NotificationsModule,
  ],
  controllers: [RegistrationController, AccountDeletionController, MeController],
  providers: [
    AccountDeletionService,
    AccountRemoval,
    RegistrationService,
    ProfileService,
    SessionsService,
  ],
  exports: [AccountRemoval],
})
export class AccountModule {}
