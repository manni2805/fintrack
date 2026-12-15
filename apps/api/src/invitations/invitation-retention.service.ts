import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { CLOCK, type Clock } from '../common/clock.js';

/** How long a finished invitation is kept after it ended (data model: household_invitation). */
export const FINISHED_INVITATION_RETENTION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Both kinds of invitation have the columns used here. */
const TABLES = ['household_invitation', 'app_invitation'] as const;

/** When an invitation ended: accepted, revoked or expired, whichever came first. */
const ENDED_AT = 'LEAST(accepted_at, revoked_at, expires_at)';

/**
 * Finished invitations hold the address they were bound to. They are kept for a while, so that S13
 * and B21 can still show that an invitation was used, then deleted (ADR 0012, data model).
 */
@Injectable()
export class InvitationRetention {
  constructor(
    private readonly dataSource: DataSource,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * Deletes invitations that ended more than 30 days ago; returns how many. Rows that somebody has
   * locked are left for the next run, so the clean-up never waits for anyone, and nobody for it.
   */
  async deletePastRetention(): Promise<number> {
    const before = new Date(
      this.clock.now().getTime() - FINISHED_INVITATION_RETENTION_DAYS * DAY_MS,
    );
    let deleted = 0;
    for (const table of TABLES) {
      const [, count] = (await this.dataSource.query(
        `DELETE FROM ${table} WHERE id IN (
           SELECT id FROM ${table} WHERE ${ENDED_AT} <= $1 FOR UPDATE SKIP LOCKED)`,
        [before],
      )) as [unknown, number];
      deleted += count;
    }
    return deleted;
  }

  /**
   * Inside the deletion of an account, which holds the lock of the user: deletes the finished
   * invitations bound to the user's address or accepted by the user. Open ones that somebody else
   * sent to the address stay until they end; they may still be used to sign up again.
   */
  async deleteFinishedOf(userId: string, manager: EntityManager): Promise<void> {
    for (const table of TABLES) {
      await manager.query(
        `DELETE FROM ${table} i USING app_user u
          WHERE u.id = $1 AND (i.email = u.email OR i.accepted_by = u.id)
            AND ${ENDED_AT} <= $2`,
        [userId, this.clock.now()],
      );
    }
  }
}
