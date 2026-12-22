import { type AdminRegistrationUpdateRequest, ErrorCode } from '@fintrack/shared';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { type AuditChange, AuditService } from '../../audit/audit.service.js';
import type { SignedInSession } from '../../auth/session/auth.guard.js';
import { CLOCK, type Clock } from '../../common/clock.js';
import { ApiException } from '../../http/api-exception.js';
import type { InstanceSettings } from '../../instance/instance-settings.entity.js';
import { InstanceSettingsService } from '../../instance/instance-settings.service.js';
import { requireAdministrator } from '../users/administrator-change.js';
import type { AdminRegistrationDto } from './admin-registration.dto.js';

const toDto = (settings: InstanceSettings): AdminRegistrationDto => ({
  registrationMode: settings.registrationMode,
  householdInviteSignup: settings.householdInviteSignup,
});

/** Who can create an account (S33, ADR 0010). It needs no proof beyond the session (ADR 0030). */
@Injectable()
export class AdminRegistrationService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly settings: InstanceSettingsService,
    private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async get(): Promise<AdminRegistrationDto> {
    return toDto(await this.settings.get());
  }

  /**
   * Under the lock that a sign-up takes as well: what is let in afterwards follows the new settings.
   * No invitation ends. Values that are the same are neither written nor recorded.
   */
  async update(
    request: AdminRegistrationUpdateRequest,
    admin: SignedInSession,
    ip: string,
  ): Promise<AdminRegistrationDto> {
    const { registrationMode, householdInviteSignup } = request;
    if (registrationMode === undefined && householdInviteSignup === undefined) {
      throw new ApiException(400, ErrorCode.VALIDATION_FAILED);
    }
    return this.dataSource.transaction(async (manager) => {
      // The stronger lock first: raising the shared one of the check below could deadlock.
      await manager.query('SELECT 1 FROM instance_settings WHERE id = 1 FOR UPDATE');
      await requireAdministrator(admin, manager);
      const before = toDto(await this.settings.get(manager));
      const after: AdminRegistrationDto = {
        registrationMode: registrationMode ?? before.registrationMode,
        householdInviteSignup: householdInviteSignup ?? before.householdInviteSignup,
      };
      const changes: Record<string, AuditChange> = {};
      for (const key of ['registrationMode', 'householdInviteSignup'] as const) {
        if (before[key] !== after[key]) changes[key] = { from: before[key], to: after[key] };
      }
      if (Object.keys(changes).length === 0) return before;
      await manager.query(
        `UPDATE instance_settings
            SET registration_mode = $1, household_invite_signup = $2, updated_at = $3, updated_by = $4
          WHERE id = 1`,
        [after.registrationMode, after.householdInviteSignup, this.clock.now(), admin.userId],
      );
      await this.audit.record(
        {
          action: 'admin.registration.updated',
          actorUserId: admin.userId,
          meta: { ip, ...changes },
        },
        manager,
      );
      return after;
    });
  }
}
