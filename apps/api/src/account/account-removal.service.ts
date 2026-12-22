import { ErrorCode } from '@fintrack/shared';
import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { SessionService } from '../auth/session/session.service.js';
import { MembershipEnding } from '../households/membership-ending.service.js';
import { ApiException } from '../http/api-exception.js';
import { isAdministrator } from '../instance/administrator.js';
import { InvitationRetention } from '../invitations/invitation-retention.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { withAccountLocked } from './account-lock.js';

/** 409: the administrator has to pass the role on first (B26, ADR 0030). */
export const stillAdministrator = () => new ApiException(409, ErrorCode.LAST_INSTANCE_ADMIN);

/**
 * Deletes a user with everything that belongs to them alone (B26, ADR 0011, ADR 0012). Records in
 * shared households stay without a name ("Deleted user"). Proving that the request comes from the
 * user is the caller's part (`confirm`).
 */
@Injectable()
export class AccountRemoval {
  constructor(
    private readonly dataSource: DataSource,
    private readonly ending: MembershipEnding,
    private readonly sessions: SessionService,
    private readonly invitations: InvitationRetention,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Whether the user is the administrator, who cannot delete the account. */
  isAdministrator(userId: string): Promise<boolean> {
    return isAdministrator(userId, this.dataSource.manager);
  }

  /**
   * Deletes the user in one transaction. `confirm` runs once every lock is held
   * (`withAccountLocked`) and before anything changes; it returns `null`, or a reason that is passed
   * on with nothing deleted. Throws 401 if the user is gone already and 409 LAST_INSTANCE_ADMIN.
   */
  async remove<R extends string>(
    userId: string,
    ip: string,
    confirm: (manager: EntityManager) => Promise<R | null>,
  ): Promise<R | null> {
    return withAccountLocked(this.dataSource, { userId }, async (manager, users) => {
      if (!users.has(userId)) throw new ApiException(401, ErrorCode.UNAUTHENTICATED);
      const refused = await confirm(manager);
      if (refused === null) await this.removeIn(userId, { ip }, manager);
      return refused;
    });
  }

  /**
   * The deletion itself, inside `withAccountLocked`. `actorUserId` is the administrator who deletes
   * the account of somebody else (ADR 0030). What is not named here goes or loses the user by its
   * foreign key.
   */
  async removeIn(
    userId: string,
    { ip, actorUserId }: { ip: string; actorUserId?: string },
    manager: EntityManager,
  ): Promise<void> {
    if (await isAdministrator(userId, manager)) throw stillAdministrator();
    const memberships = (await manager.query(
      `SELECT h.id, h.is_private
         FROM household_member m JOIN household h ON h.id = m.household_id
        WHERE m.user_id = $1 ORDER BY h.id`,
      [userId],
    )) as { id: string; is_private: boolean }[];
    for (const { id, is_private } of memberships) {
      if (is_private) await manager.query('DELETE FROM household WHERE id = $1', [id]);
      else await this.ending.endForDeletedAccount(manager, id, userId);
    }
    // No notification keeps the name: what was told about the user stays, as a “Deleted user”.
    await this.notifications.forgetMember(manager, userId);
    // After the memberships: the user's own open invitations are finished now as well.
    await this.invitations.deleteFinishedOf(userId, manager);
    const endedSessions = await this.sessions.endAllOfUser(userId, manager);
    await manager.query('DELETE FROM app_user WHERE id = $1', [userId]);
    // No actor for the own account: the foreign key would clear it anyway. The id alone names nobody
    // any more, but it links this event to the earlier ones about the same user.
    await this.audit.record(
      {
        action: 'auth.account.deleted',
        actorUserId,
        target: { type: 'app_user', id: userId },
        meta: { ip, endedSessions },
      },
      manager,
    );
  }
}
