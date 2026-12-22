import type { DataSource } from 'typeorm';
import type { AuditService } from '../audit/audit.service.js';
import { endSessionsOfUser } from '../auth/session/end-sessions.js';
import { lockUsers } from '../auth/sign-in/lock-user.js';
import type { Clock } from '../common/clock.js';

export type OperatorTransfer =
  | { result: 'notSetUp' | 'unknownAccount' | 'alreadyAdministrator' }
  | {
      result: 'transferred';
      endedSessions: number;
      hasSecondFactor: boolean;
      /** The account was deactivated until now. */
      activated: boolean;
    };

/** Moves the role of the one administrator (ADR 0030). Only the CLI does so far. */
export class AdministratorRole {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  /**
   * The emergency exit of the CLI (`make-admin`): no proof, because whoever runs it has the server.
   * `userId` is `null` for an unknown address; an instance that is not set up is reported first.
   *
   * One transaction with the locks in the documented order: the settings, then both users by id. The
   * previous administrator is signed out everywhere, because somebody else may be using that account.
   * A deactivated account becomes active again: only the administrator could do that otherwise.
   */
  async transferByOperator(userId: string | null): Promise<OperatorTransfer> {
    return this.dataSource.transaction(async (manager): Promise<OperatorTransfer> => {
      const [settings] = (await manager.query(
        `SELECT admin_user_id FROM instance_settings
          WHERE id = 1 AND setup_completed_at IS NOT NULL FOR UPDATE`,
      )) as { admin_user_id: string }[];
      if (settings === undefined) return { result: 'notSetUp' };
      if (userId === null) return { result: 'unknownAccount' };
      const previousAdminId = settings.admin_user_id;
      if (previousAdminId === userId) return { result: 'alreadyAdministrator' };

      const target = (await lockUsers([previousAdminId, userId], manager)).get(userId);
      if (target === undefined) return { result: 'unknownAccount' };
      const activated = target.deactivated;
      if (activated) {
        await manager.query('UPDATE app_user SET deactivated_at = NULL WHERE id = $1', [userId]);
      }

      await manager.query(
        'UPDATE instance_settings SET admin_user_id = $1, updated_at = $2, updated_by = NULL WHERE id = 1',
        [userId, this.clock.now()],
      );
      const endedSessions = await endSessionsOfUser(previousAdminId, manager);
      await this.audit.record(
        {
          action: 'admin.role.transferred',
          target: { type: 'app_user', id: userId },
          meta: {
            origin: 'cli',
            endedSessions,
            previousAdminId,
            ...(activated ? { activated: true } : {}),
          },
        },
        manager,
      );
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
}
