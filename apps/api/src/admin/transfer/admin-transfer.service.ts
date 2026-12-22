import { ErrorCode } from '@fintrack/shared';
import { Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { DataSource, type EntityManager } from 'typeorm';
import { notEnabled } from '../../auth/mfa/mfa-errors.js';
import { SecondFactorService } from '../../auth/mfa/second-factor.service.js';
import type { SignedInSession } from '../../auth/session/auth.guard.js';
import { SessionService, type StartedSession } from '../../auth/session/session.service.js';
import { lockUsers } from '../../auth/sign-in/lock-user.js';
import { ApiException } from '../../http/api-exception.js';
import { clientAddress } from '../../http/client-address.js';
import { AdministratorRole } from '../../instance/administrator-role.service.js';
import { requireAdministrator } from '../users/administrator-change.js';
import { AdministratorProof } from '../users/administrator-proof.service.js';
import type { AdminTransferRequestDto } from './admin-transfer.dto.js';

/** The administrator gives the role to somebody else (B38, ADR 0030). */
@Injectable()
export class AdminTransferService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly factors: SecondFactorService,
    private readonly proof: AdministratorProof,
    private readonly sessions: SessionService,
    private readonly role: AdministratorRole,
  ) {}

  /**
   * Always with password and code. What can never succeed is answered before the password, so no
   * attempt is counted, and again under the locks, so no code is used up. Returns the session that
   * replaces the one of the request; all others of both people stay, because the role is read at
   * every request.
   */
  async transfer(
    dto: AdminTransferRequestDto,
    admin: SignedInSession,
    request: Request,
  ): Promise<StartedSession> {
    const ip = clientAddress(request);
    // As the database writes it: the ids are compared and sorted as text.
    const userId = dto.userId.toLowerCase();
    await this.assertPossible(admin.userId, userId, this.dataSource.manager);
    let next: StartedSession | undefined;
    await this.proof.require('transfer', { userId, admin, proof: dto, ip }, (confirm) =>
      this.dataSource.transaction(async (manager) => {
        // The stronger lock first: raising the shared one of the check below could deadlock.
        await manager.query('SELECT 1 FROM instance_settings WHERE id = 1 FOR UPDATE');
        await requireAdministrator(admin, manager);
        await lockUsers([admin.userId, userId], manager);
        await this.assertPossible(admin.userId, userId, manager);
        const refused = await confirm(manager);
        if (refused !== null) return refused;
        next = await this.sessions.rotate(admin, request, manager, { passwordConfirmed: true });
        await this.role.moveIn(manager, {
          from: admin.userId,
          to: userId,
          actorUserId: admin.userId,
          meta: { ip, origin: 'admin' },
        });
        return null;
      }),
    );
    if (next === undefined) throw new Error('The transfer ended without a session');
    return next;
  }

  /** 409 if the administrator has no second factor to prove, or the person cannot get the role. */
  private async assertPossible(
    adminId: string,
    userId: string,
    manager: EntityManager,
  ): Promise<void> {
    if ((await this.factors.status(adminId, manager)) === null) throw notEnabled();
    if (userId === adminId || !(await canReceiveRole(userId, manager))) {
      throw new ApiException(409, ErrorCode.TRANSFER_TARGET_INVALID);
    }
  }
}

/** An active account with a confirmed second factor. */
async function canReceiveRole(userId: string, manager: EntityManager): Promise<boolean> {
  const rows = (await manager.query(
    `SELECT 1 FROM app_user u JOIN user_totp f ON f.user_id = u.id
      WHERE u.id = $1 AND u.deactivated_at IS NULL AND f.confirmed_at IS NOT NULL`,
    [userId],
  )) as unknown[];
  return rows.length === 1;
}
