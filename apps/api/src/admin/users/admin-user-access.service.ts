import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { withAccountLocked } from '../../account/account-lock.js';
import { AuditService } from '../../audit/audit.service.js';
import { PasswordResetLinks } from '../../auth/password/password-reset-links.js';
import type { SignedInSession } from '../../auth/session/auth.guard.js';
import { SessionService } from '../../auth/session/session.service.js';
import { CLOCK, type Clock } from '../../common/clock.js';
import { MembershipEnding } from '../../households/membership-ending.service.js';
import { userNotFound } from './admin-user-errors.js';
import { assertSomebodyElse, lockPerson, requireAdministrator } from './administrator-change.js';

/**
 * Whether a user can get in (S32, ADR 0030). None of these changes needs a proof beyond the session:
 * they can be undone and open nobody's data.
 */
@Injectable()
export class AdminUserAccessService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly sessions: SessionService,
    private readonly links: PasswordResetLinks,
    private readonly memberships: MembershipEnding,
    private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * Keeps the account from being used: ends every session, pending sign-in and unused reset link.
   * What the person has stays, and so do the memberships. In the shared households their open
   * invitations are revoked, and where nobody active is left to look after one, a member becomes an
   * admin as well. Repeating it changes nothing.
   */
  async deactivate(userId: string, admin: SignedInSession, ip: string): Promise<void> {
    assertSomebodyElse(admin, userId);
    await withAccountLocked(
      this.dataSource,
      { userId, involved: [admin.userId] },
      async (manager, users) => {
        await requireAdministrator(admin, manager);
        const person = users.get(userId);
        if (person === undefined) throw userNotFound();
        if (person.deactivated) return;
        await manager.query('UPDATE app_user SET deactivated_at = $2 WHERE id = $1', [
          userId,
          this.clock.now(),
        ]);
        const endedSessions = await this.sessions.endAllOfUser(userId, manager);
        await this.links.deleteUnused(userId, manager);
        const shared = (await manager.query(
          `SELECT h.id FROM household_member m JOIN household h ON h.id = m.household_id
            WHERE m.user_id = $1 AND NOT h.is_private ORDER BY h.id`,
          [userId],
        )) as { id: string }[];
        for (const { id } of shared) {
          await this.memberships.handOverForDeactivated(manager, id, userId, admin.userId);
        }
        await this.audit.record(
          {
            action: 'admin.user.deactivated',
            actorUserId: admin.userId,
            target: { type: 'app_user', id: userId },
            meta: { ip, endedSessions },
          },
          manager,
        );
      },
    );
  }

  /**
   * Lets the person sign in again. Nothing that the deactivation ended or changed comes back. Where
   * nobody active looks after a shared household, the person becomes an admin of it.
   */
  async activate(userId: string, admin: SignedInSession, ip: string): Promise<void> {
    assertSomebodyElse(admin, userId);
    await withAccountLocked(
      this.dataSource,
      { userId, involved: [admin.userId] },
      async (manager, users) => {
        await requireAdministrator(admin, manager);
        const person = users.get(userId);
        if (person === undefined) throw userNotFound();
        if (!person.deactivated) return;
        await manager.query('UPDATE app_user SET deactivated_at = NULL WHERE id = $1', [userId]);
        await this.memberships.takeOverForActivated(manager, userId);
        await this.audit.record(
          {
            action: 'admin.user.activated',
            actorUserId: admin.userId,
            target: { type: 'app_user', id: userId },
            meta: { ip },
          },
          manager,
        );
      },
    );
  }

  /** Ends every session and pending sign-in of the person; nothing is recorded if there is none. */
  async signOut(userId: string, admin: SignedInSession, ip: string): Promise<void> {
    assertSomebodyElse(admin, userId);
    await this.dataSource.transaction(async (manager) => {
      await lockPerson(admin, userId, manager);
      const open = (await manager.query(
        `SELECT 1 FROM user_session
          WHERE (user_id = $1 OR pending_user_id = $1)
            AND idle_expires_at > $2 AND absolute_expires_at > $2 LIMIT 1`,
        [userId, this.clock.now()],
      )) as unknown[];
      const endedSessions = await this.sessions.endAllOfUser(userId, manager);
      if (open.length === 0) return;
      await this.audit.record(
        {
          action: 'auth.session.ended',
          actorUserId: admin.userId,
          target: { type: 'app_user', id: userId },
          meta: { ip, endedSessions },
        },
        manager,
      );
    });
  }
}
