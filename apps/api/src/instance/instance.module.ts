import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { ConfigController } from './config.controller.js';
import { InstanceSettingsService } from './instance-settings.service.js';
import { SetupController } from './setup.controller.js';
import { SetupService } from './setup.service.js';

/** Instance settings, `GET /api/config` and the instance setup (ADR 0010). */
@Module({
  imports: [AuthModule, AuditModule],
  controllers: [ConfigController, SetupController],
  providers: [InstanceSettingsService, SetupService],
  exports: [InstanceSettingsService],
})
export class InstanceModule {}
