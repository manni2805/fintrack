import { Module } from '@nestjs/common';
import { AuditService } from './audit.service.js';

/** The audit log of security events (`audit_event`, ADR 0012). */
@Module({
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
