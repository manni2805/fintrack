import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { AuditService } from '../../audit/audit.service.js';
import { endSessionsOfUser } from '../session/end-sessions.js';
import { lockUser } from '../sign-in/lock-user.js';
import { removeSecondFactor } from './remove-second-factor.js';

/** Who resets it: the operator in the container, or the administrator in the app. */
export type ResetBy = { origin: 'cli' } | { origin: 'admin'; actorUserId: string; ip: string };

/**
 * Removes the second factor of somebody who lost the phone and the recovery codes (ADR 0024). The
 * password stays: whoever signs in next still needs it, and sets up a new second factor where it is
 * required.
 */
@Injectable()
export class SecondFactorReset {
  constructor(private readonly audit: AuditService) {}

  /**
   * In the caller's transaction. Removes authenticator and recovery codes and ends every session and
   * pending sign-in. Returns how many sessions ended, or `null` with nothing changed if there is no
   * second factor.
   */
  async reset(userId: string, by: ResetBy, manager: EntityManager): Promise<number | null> {
    await lockUser(userId, manager);
    if (!(await removeSecondFactor(userId, manager))) return null;
    const endedSessions = await endSessionsOfUser(userId, manager);
    await this.audit.record(
      {
        action: 'auth.mfa.reset',
        actorUserId: by.origin === 'admin' ? by.actorUserId : null,
        target: { type: 'app_user', id: userId },
        meta: { origin: by.origin, ...(by.origin === 'admin' && { ip: by.ip }), endedSessions },
      },
      manager,
    );
    return endedSessions;
  }
}
