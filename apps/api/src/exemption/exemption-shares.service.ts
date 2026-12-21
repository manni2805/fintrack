import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { type AuditAction, AuditService } from '../audit/audit.service.js';
import { CLOCK, type Clock } from '../common/clock.js';
import {
  HouseholdAccess,
  type HouseholdContext,
  lockHouseholds,
} from '../households/access/household-access.js';
import {
  RecordAccess,
  type RecordContext,
  type RecordRule,
} from '../households/access/record-access.js';
import type { ExemptionShareDto } from './dto/exemption.dto.js';

/** Only the managing user: whoever may write in the holder's own household (ADR 0011). */
const OWN_HOLDER: RecordRule = { record: 'exemptionHolder', actions: ['exemption.write'] };

/**
 * In which shared households a holder can be seen (B33; ADR 0011, exception). The database cannot
 * check a share, because it is the one reference across households: every write here checks both
 * sides under the locks of both households.
 */
@Injectable()
export class ExemptionSharesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly access: HouseholdAccess,
    private readonly records: RecordAccess,
    private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** The shared households the holder is shared into and the managing user is a member of. */
  async list({ recordId, userId }: RecordContext): Promise<ExemptionShareDto[]> {
    const rows = (await this.dataSource.query(
      `SELECT s.household_id, s.created_at
         FROM exemption_share s
         JOIN household_member m ON m.household_id = s.household_id AND m.user_id = $2
        WHERE s.holder_id = $1
        ORDER BY s.created_at, s.household_id`,
      [recordId, userId],
    )) as { household_id: string; created_at: Date }[];
    return rows.map((row) => ({
      householdId: row.household_id,
      createdAt: row.created_at.toISOString(),
    }));
  }

  /** Shares the holder into the household; a repeated request changes nothing. */
  async share(target: HouseholdContext, holderId: string): Promise<void> {
    await this.change(target, holderId, 'exemption.shared', async (manager, holder) => {
      const created = (await manager.query(
        `INSERT INTO exemption_share (household_id, holder_id, shared_by, created_at)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT ON CONSTRAINT pk_exemption_share DO NOTHING
         RETURNING holder_id`,
        [target.householdId, holder.recordId, target.userId, this.clock.now()],
      )) as unknown[];
      return created.length > 0;
    });
  }

  /** Takes the share back; a missing one is no error. */
  async unshare(target: HouseholdContext, holderId: string): Promise<void> {
    await this.change(target, holderId, 'exemption.unshared', async (manager, holder) => {
      const [, count] = (await manager.query(
        'DELETE FROM exemption_share WHERE household_id = $1 AND holder_id = $2',
        [target.householdId, holder.recordId],
      )) as [unknown, number];
      return count > 0;
    });
  }

  /**
   * Runs a change once the user is the managing user of the holder and a member of the shared
   * household, 404 otherwise. Both are read again after the rows of both households are locked:
   * the end of a membership holds the lock of its household too, so it either removes this share or
   * is seen here. `write` returns whether it changed something; only then it is in the audit log.
   */
  private async change(
    { householdId, userId }: HouseholdContext,
    holderId: string,
    action: AuditAction,
    write: (manager: EntityManager, holder: RecordContext) => Promise<boolean>,
  ): Promise<void> {
    const found = await this.records.require(userId, holderId, OWN_HOLDER);
    await this.dataSource.transaction(async (manager) => {
      await lockHouseholds(manager, [found.householdId, householdId]);
      const holder = await this.records.require(userId, holderId, OWN_HOLDER, manager);
      await this.access.require(userId, householdId, 'exemption.share', manager);
      if (!(await write(manager, holder))) return;
      await this.audit.record(
        {
          action,
          actorUserId: userId,
          householdId,
          target: { type: 'exemption_holder', id: holder.recordId },
        },
        manager,
      );
    });
  }
}
