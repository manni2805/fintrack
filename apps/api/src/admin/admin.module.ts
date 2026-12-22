import { Module } from '@nestjs/common';
import { AccountModule } from '../account/account.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { HouseholdsModule } from '../households/households.module.js';
import { AdministratorRole } from '../instance/administrator-role.service.js';
import { InstanceModule } from '../instance/instance.module.js';
import { InvitationsModule } from '../invitations/invitations.module.js';
import { MailModule } from '../mail/mail.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { AdminInvitationsController } from './invitations/admin-invitations.controller.js';
import { AdminInvitationsService } from './invitations/admin-invitations.service.js';
import { AdminLogController } from './log/admin-log.controller.js';
import { AdminLogService } from './log/admin-log.service.js';
import { AdminRegistrationController } from './registration/admin-registration.controller.js';
import { AdminRegistrationService } from './registration/admin-registration.service.js';
import { AdminOverviewController } from './status/admin-overview.controller.js';
import { AdminOverviewService } from './status/admin-overview.service.js';
import { AdminStatusController } from './status/admin-status.controller.js';
import { AdminStatusService } from './status/admin-status.service.js';
import { AdminTestMailController } from './status/admin-test-mail.controller.js';
import { AdminTestMailService } from './status/admin-test-mail.service.js';
import { GatewayCheck } from './status/container-gateways.js';
import { AdminTransferController } from './transfer/admin-transfer.controller.js';
import { AdminTransferService } from './transfer/admin-transfer.service.js';
import { AdminNotices } from './users/admin-notices.service.js';
import { AdminUserAccessService } from './users/admin-user-access.service.js';
import { AdminUserCredentialsService } from './users/admin-user-credentials.service.js';
import { AdminUserDeletionService } from './users/admin-user-deletion.service.js';
import { AdministratorProof } from './users/administrator-proof.service.js';
import { AdminUsersController } from './users/admin-users.controller.js';
import { AdminUsersService } from './users/admin-users.service.js';

/** The administration of the instance (ADR 0030): everything below `/api/admin`. */
@Module({
  imports: [
    AccountModule,
    AuditModule,
    AuthModule,
    HouseholdsModule,
    InstanceModule,
    InvitationsModule,
    MailModule,
    NotificationsModule,
  ],
  controllers: [
    AdminRegistrationController,
    AdminInvitationsController,
    AdminOverviewController,
    AdminStatusController,
    AdminTestMailController,
    AdminTransferController,
    AdminUsersController,
    AdminLogController,
  ],
  providers: [
    AdminRegistrationService,
    AdminInvitationsService,
    AdminOverviewService,
    AdminStatusService,
    AdminTestMailService,
    GatewayCheck,
    AdministratorRole,
    AdminTransferService,
    AdminUsersService,
    AdminUserAccessService,
    AdminUserCredentialsService,
    AdminUserDeletionService,
    AdministratorProof,
    AdminNotices,
    AdminLogService,
  ],
})
export class AdminModule {}
