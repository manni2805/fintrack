import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { HouseholdAccess, type HouseholdContext } from '../households/access/household-access.js';
import { RecordAccess, type RecordContext } from '../households/access/record-access.js';
import { ExemptionReader, type SharedHolder } from './exemption-reader.js';

/**
 * The holders shared into a household, for one of its members (ADR 0011, exception). All four
 * conditions are in this query: the user is a member, the household is a shared one, the share
 * exists and the household's `share_exemption` is on – for its admins too.
 */
async function sharedHolders(
  manager: EntityManager,
  householdId: string,
  userId: string,
): Promise<SharedHolder[]> {
  const rows = (await manager.query(
    `SELECT o.id, o.household_id, owner.user_id AS owner_id, u.name AS owner_name
       FROM exemption_share s
       JOIN household h ON h.id = s.household_id AND NOT h.is_private AND h.share_exemption
       JOIN household_member m ON m.household_id = h.id AND m.user_id = $2
       JOIN exemption_holder o ON o.id = s.holder_id
       JOIN household_member owner ON owner.household_id = o.household_id
       JOIN app_user u ON u.id = owner.user_id
      WHERE s.household_id = $1`,
    [householdId, userId],
  )) as { id: string; household_id: string; owner_id: string; owner_name: string }[];
  return rows.map((row) => ({
    id: row.id,
    householdId: row.household_id,
    sharedByName: row.owner_id === userId ? undefined : row.owner_name,
  }));
}

/**
 * Decides what a read of exemption data may see: everything in the managing user's own private
 * household, or in a shared household only the holders shared into it. A read through a share
 * checks the access again and reads in one snapshot (REPEATABLE READ), so a share that ends or a
 * year that moves to another holder after the guard cannot show anything it should not.
 */
@Injectable()
export class ExemptionReading {
  constructor(
    private readonly dataSource: DataSource,
    private readonly access: HouseholdAccess,
    private readonly records: RecordAccess,
  ) {}

  /** Reads what is visible in a household. */
  async inHousehold<T>(
    { householdId, userId, membership }: HouseholdContext,
    read: (reader: ExemptionReader) => Promise<T>,
  ): Promise<T> {
    if (membership.isPrivate) {
      return read(new ExemptionReader(this.dataSource.manager, householdId));
    }
    return this.dataSource.transaction('REPEATABLE READ', async (manager) => {
      await this.access.require(userId, householdId, 'exemption.read', manager);
      return read(new ExemptionReader(manager, await sharedHolders(manager, householdId, userId)));
    });
  }

  /**
   * Reads something about a record. `current` is the record as the same snapshot sees it;
   * `current.sharedInto` says whether a reader gets the answer.
   */
  async ofRecord<T>(
    record: RecordContext,
    read: (reader: ExemptionReader, manager: EntityManager, current: RecordContext) => Promise<T>,
  ): Promise<T> {
    if (record.sharedInto === undefined) {
      const { manager } = this.dataSource;
      return read(new ExemptionReader(manager, record.householdId), manager, record);
    }
    return this.dataSource.transaction('REPEATABLE READ', async (manager) => {
      const current = await this.records.require(
        record.userId,
        record.recordId,
        { record: record.record, actions: ['exemption.read'] },
        manager,
      );
      const scope =
        current.sharedInto === undefined
          ? current.householdId
          : await sharedHolders(manager, current.sharedInto, current.userId);
      return read(new ExemptionReader(manager, scope), manager, current);
    });
  }
}
