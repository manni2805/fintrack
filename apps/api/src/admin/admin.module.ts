import { Module } from '@nestjs/common';
import { AccountModule } from '../account/account.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { HouseholdsModule } from '../households/households.module.js';
import { MailModule } from '../mail/mail.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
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
    MailModule,
    NotificationsModule,
  ],
  controllers: [AdminUsersController],
  providers: [
    AdminUsersService,
    AdminUserAccessService,
    AdminUserCredentialsService,
    AdminUserDeletionService,
    AdministratorProof,
    AdminNotices,
  ],
})
export class AdminModule {}
