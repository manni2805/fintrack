import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { withAccountLocked } from '../account/account-lock.js';
import { type AuditEntry, AuditService } from '../audit/audit.service.js';
import { endSessionsOfUser } from '../auth/session/end-sessions.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { MembershipEnding } from '../households/membership-ending.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';

export type OperatorTransfer =
  | { result: 'notSetUp' | 'unknownAccount' | 'alreadyAdministrator' }
  | {
      result: 'transferred';
      endedSessions: number;
      hasSecondFactor: boolean;
      /** The account was deactivated until now. */
      activated: boolean;
    };

/** The role moves from one user to another. */
export interface RoleChange {
  from: string;
  to: string;
  /** The administrator who passes it on, or `null` on the command line. */
  actorUserId: string | null;
  /** For `admin.role.transferred`. */
  meta: AuditEntry['meta'];
}

/** Moves the role of the one administrator (ADR 0030), for the CLI and for the transfer in the app. */
@Injectable()
export class AdministratorRole {
  constructor(
    private readonly dataSource: DataSource,
    private readonly memberships: MembershipEnding,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * The emergency exit of the CLI (`make-admin`): no proof, because whoever runs it has the server.
   * `userId` is `null` for an unknown address; an instance that is not set up is reported first.
   *
   * One transaction with the locks in the documented order (`withAccountLocked`), with both users.
   * The previous administrator is signed out everywhere, because somebody else may be using that
   * account. A deactivated account becomes active again: only the administrator could do that
   * otherwise. It has the same result in its households as an activation in the app.
   */
  async transferByOperator(userId: string | null): Promise<OperatorTransfer> {
    if (userId === null) {
      const previous = await currentAdministrator(this.dataSource.manager);
      return { result: previous === null ? 'notSetUp' : 'unknownAccount' };
    }
    const involved = async (manager: EntityManager) => {
      const previous = await currentAdministrator(manager);
      return previous === null ? [] : [previous];
    };
    return withAccountLocked(this.dataSource, { userId, involved }, async (manager, users) => {
      const previousAdminId = await currentAdministrator(manager);
      if (previousAdminId === null) return { result: 'notSetUp' };
      if (previousAdminId === userId) return { result: 'alreadyAdministrator' };
      const target = users.get(userId);
      if (target === undefined) return { result: 'unknownAccount' };
      const activated = target.deactivated;
      if (activated) {
        await manager.query('UPDATE app_user SET deactivated_at = NULL WHERE id = $1', [userId]);
        await this.memberships.takeOverForActivated(manager, userId);
      }

      const endedSessions = await endSessionsOfUser(previousAdminId, manager);
      await this.moveIn(manager, {
        from: previousAdminId,
        to: userId,
        actorUserId: null,
        meta: {
          origin: 'cli',
          endedSessions,
          previousAdminId,
          ...(activated ? { activated: true } : {}),
        },
      });
      const secondFactor = (await manager.query(
        'SELECT 1 FROM user_totp WHERE user_id = $1 AND confirmed_at IS NOT NULL',
        [userId],
      )) as unknown[];
      return {
        result: 'transferred',
        endedSessions,
        hasSecondFactor: secondFactor.length === 1,
        activated,
      };
    });
  }

  /**
   * The change itself, the same for everybody who may make it. The caller's transaction holds the
   * lock of the instance settings and of both users, and has checked that `from` has the role. One
   * statement, so there is no moment with two administrators or none. Both are told in the app.
   */
  async moveIn(manager: EntityManager, { from, to, actorUserId, meta }: RoleChange): Promise<void> {
    await manager.query(
      'UPDATE instance_settings SET admin_user_id = $1, updated_at = $2, updated_by = $3 WHERE id = 1',
      [to, this.clock.now(), actorUserId],
    );
    await this.notifications.adminActivity(manager, to, 'roleReceived');
    await this.notifications.adminActivity(manager, from, 'roleLost');
    await this.audit.record(
      {
        action: 'admin.role.transferred',
        actorUserId,
        target: { type: 'app_user', id: to },
        meta,
      },
      manager,
    );
  }
}

/** The administrator, or `null` before the setup. */
async function currentAdministrator(manager: EntityManager): Promise<string | null> {
  const [settings] = (await manager.query(
    'SELECT admin_user_id FROM instance_settings WHERE id = 1 AND setup_completed_at IS NOT NULL',
  )) as { admin_user_id: string }[];
  return settings?.admin_user_id ?? null;
}
