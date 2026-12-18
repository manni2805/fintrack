import { ErrorCode } from '@fintrack/shared';
import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { SessionService } from '../auth/session/session.service.js';
import { MembershipEnding } from '../households/membership-ending.service.js';
import { ApiException } from '../http/api-exception.js';
import { InvitationRetention } from '../invitations/invitation-retention.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';

/** 409: nobody could look after the instance any more (B26, ADR 0010). */
export const lastInstanceAdmin = () => new ApiException(409, ErrorCode.LAST_INSTANCE_ADMIN);

/**
 * Every household whose row a deletion changes or deletes: those the user belongs to, and those
 * they only created (`created_by` becomes null). In the order in which they are locked.
 */
const HOUSEHOLDS_OF_USER = `
  SELECT h.id FROM household h
   WHERE h.created_by = $1
      OR EXISTS (SELECT 1 FROM household_member m WHERE m.household_id = h.id AND m.user_id = $1)
   ORDER BY h.id`;

/** Each further attempt needs another household that the same user joined or created meanwhile. */
const MAX_ATTEMPTS = 10;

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

  /** Whether the user is the only instance admin, who cannot delete the account. */
  async isLastInstanceAdmin(
    userId: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<boolean> {
    const [row] = (await manager.query(
      `SELECT u.is_instance_admin AND NOT EXISTS (
                SELECT 1 FROM app_user o WHERE o.is_instance_admin AND o.id <> u.id
              ) AS last
         FROM app_user u WHERE u.id = $1`,
      [userId],
    )) as { last: boolean }[];
    return row?.last === true;
  }

  /**
   * Deletes the user in one transaction. `confirm` runs once every lock is held and before anything
   * changes; it returns `null`, or a reason that is passed on with nothing deleted. Throws 401 if
   * the user is gone already and 409 LAST_INSTANCE_ADMIN.
   */
  async remove<R extends string>(
    userId: string,
    ip: string,
    confirm: (manager: EntityManager) => Promise<R | null>,
  ): Promise<R | null> {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      const outcome = await this.dataSource.transaction(async (manager) => {
        if (!(await this.lock(userId, manager))) return 'householdsChanged';
        const refused = await confirm(manager);
        if (refused === null) await this.delete(userId, ip, manager);
        return { refused };
      });
      if (outcome !== 'householdsChanged') return outcome.refused;
    }
    throw new Error('The households of the user kept changing while the account was deleted');
  }

  /**
   * Takes every lock in the order of the rest of the API: the instance settings (as the sign-up),
   * the households by id, then the user. From then on nobody can refer to the user, so no
   * membership begins any more. Returns false if one began while this waited: its household comes
   * too late for the order, so the caller lets all locks go and starts again.
   *
   * The lock of the settings also lets deletions run one after the other, so two instance admins
   * cannot both go.
   */
  private async lock(userId: string, manager: EntityManager): Promise<boolean> {
    await manager.query('SELECT 1 FROM instance_settings WHERE id = 1 FOR UPDATE');
    const locked = new Set(
      (
        (await manager.query(`${HOUSEHOLDS_OF_USER} FOR UPDATE OF h`, [userId])) as { id: string }[]
      ).map(({ id }) => id),
    );
    const user = (await manager.query('SELECT 1 FROM app_user WHERE id = $1 FOR UPDATE', [
      userId,
    ])) as unknown[];
    if (user.length === 0) throw new ApiException(401, ErrorCode.UNAUTHENTICATED);
    // A statement of its own, so it sees what was committed while the locks were awaited.
    const current = (await manager.query(HOUSEHOLDS_OF_USER, [userId])) as { id: string }[];
    return current.every(({ id }) => locked.has(id));
  }

  /** Under all locks. What is not named here goes or loses the user by its foreign key. */
  private async delete(userId: string, ip: string, manager: EntityManager): Promise<void> {
    if (await this.isLastInstanceAdmin(userId, manager)) throw lastInstanceAdmin();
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
    // No actor: the foreign key would clear it anyway. The id alone names nobody any more, but it
    // links this event to the earlier ones about the same user.
    await this.audit.record(
      {
        action: 'auth.account.deleted',
        target: { type: 'app_user', id: userId },
        meta: { ip, endedSessions },
      },
      manager,
    );
  }
}
