import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { HouseholdsModule } from '../households/households.module.js';
import { AdminUserAccessService } from './users/admin-user-access.service.js';
import { AdminUsersController } from './users/admin-users.controller.js';
import { AdminUsersService } from './users/admin-users.service.js';

/** The administration of the instance (ADR 0030): everything below `/api/admin`. */
@Module({
  imports: [AuditModule, AuthModule, HouseholdsModule],
  controllers: [AdminUsersController],
  providers: [AdminUsersService, AdminUserAccessService],
})
export class AdminModule {}
