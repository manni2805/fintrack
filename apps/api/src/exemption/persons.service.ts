import { ErrorCode, PERSONS_PER_HOUSEHOLD, type PersonCreateRequest } from '@fintrack/shared';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { assertClientId } from '../common/client-id.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { violatedUniqueConstraint } from '../database/unique-violation.js';
import { lockSharesOf } from '../households/access/exemption-share-ending.js';
import {
  HouseholdAccess,
  type HouseholdContext,
  householdNotFound,
} from '../households/access/household-access.js';
import { RecordAccess, type RecordContext } from '../households/access/record-access.js';
import { ApiException } from '../http/api-exception.js';
import type { PersonDto } from './dto/person.dto.js';
import { requireOwningHousehold } from './owning-household.js';
import { Person } from './person.entity.js';

interface PersonRow {
  id: string;
  household_id: string;
  user_id: string | null;
  display_name: string | null;
  account_name: string | null;
  created_at: Date;
}

/** The persons of a household with the current name of a linked account, oldest first. */
const PERSONS = `
  SELECT p.id, p.household_id, p.user_id, p.display_name, u.name AS account_name, p.created_at
    FROM person p
    LEFT JOIN app_user u ON u.id = p.user_id
   WHERE p.household_id = $1`;

const personDto = (row: PersonRow): PersonDto => ({
  id: row.id,
  householdId: row.household_id,
  name: row.display_name ?? row.account_name ?? '',
  hasAccount: row.user_id !== null,
  createdAt: row.created_at.toISOString(),
});

const idConflict = () => new ApiException(409, ErrorCode.ID_CONFLICT);
const isAccountOwner = () => new ApiException(409, ErrorCode.PERSON_IS_ACCOUNT_OWNER);

/**
 * The persons whose tax exemption the managing user keeps (S09, B15, B32; ADR 0002, ADR 0027): the
 * user's own person, linked to their account, and persons without an account. The guards have
 * resolved the household; every write checks it again under the lock of the household row.
 */
@Injectable()
export class PersonsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly access: HouseholdAccess,
    private readonly records: RecordAccess,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** All persons in the order they were created; the own person was the first. */
  async list({ householdId, membership }: HouseholdContext): Promise<PersonDto[]> {
    requireOwningHousehold(membership);
    const rows = (await this.dataSource.query(`${PERSONS} ORDER BY p.created_at, p.id`, [
      householdId,
    ])) as PersonRow[];
    return rows.map(personDto);
  }

  /**
   * Adds a person without an account (B32). A repeated request finds its person and creates nothing
   * (`created: false`); any other use of a known id is refused (ADR 0017).
   */
  async create(
    { householdId, userId }: HouseholdContext,
    request: PersonCreateRequest,
  ): Promise<{ person: PersonDto; created: boolean }> {
    assertClientId(request.id, this.clock.now());
    const id = request.id.toLowerCase();
    try {
      return await this.dataSource.transaction(async (manager) => {
        await this.access.require(userId, householdId, 'exemption.write', manager, { lock: true });
        const stored = await manager.findOneBy(Person, { householdId, id });
        if (stored !== null) {
          const repeated =
            stored.userId === null &&
            stored.createdBy === userId &&
            stored.displayName === request.name;
          if (!repeated) throw idConflict();
          return { person: await this.read(manager, householdId, id), created: false };
        }
        if ((await manager.countBy(Person, { householdId })) >= PERSONS_PER_HOUSEHOLD) {
          throw new ApiException(409, ErrorCode.PERSONS_LIMIT_REACHED, {
            limit: PERSONS_PER_HOUSEHOLD,
          });
        }
        await manager.insert(Person, {
          id,
          householdId,
          userId: null,
          displayName: request.name,
          createdBy: userId,
          createdAt: this.clock.now(),
        });
        return { person: await this.read(manager, householdId, id), created: true };
      });
    } catch (error) {
      // The id exists in another household; inside this one the service has looked already.
      throw violatedUniqueConstraint(error) === 'pk_person' ? idConflict() : error;
    }
  }

  /** Renames a person without an account (B32). */
  async rename(record: RecordContext, name: string): Promise<PersonDto> {
    return this.dataSource.transaction(async (manager) => {
      const person = await this.lockedPerson(record, manager);
      await manager.update(
        Person,
        { householdId: person.householdId, id: person.id },
        {
          displayName: name,
        },
      );
      return this.read(manager, person.householdId, person.id);
    });
  }

  /**
   * Deletes a person without an account (B32), together with their holders that have no years – a
   * couple's holder too, the partner stays. While a holder of the person has a year: 409
   * PERSON_HAS_HOLDERS, and nothing is deleted. Years are created under the same lock, so none can
   * appear between the check and the deletion.
   */
  async delete(record: RecordContext): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const { householdId, id } = await this.lockedPerson(record, manager);
      const withYears = (await manager.query(
        `SELECT 1 FROM exemption_holder h
          WHERE h.household_id = $1 AND (h.person_id = $2 OR h.partner_person_id = $2)
            AND EXISTS (SELECT 1 FROM exemption_year y
                         WHERE y.household_id = h.household_id AND y.holder_id = h.id)
          LIMIT 1`,
        [householdId, id],
      )) as unknown[];
      if (withYears.length > 0) throw new ApiException(409, ErrorCode.PERSON_HAS_HOLDERS);
      const holders = (await manager.query(
        `SELECT id FROM exemption_holder
          WHERE household_id = $1 AND (person_id = $2 OR partner_person_id = $2)`,
        [householdId, id],
      )) as { id: string }[];
      await lockSharesOf(
        manager,
        holders.map((holder) => holder.id),
      );
      // The years of a holder go with it (ON DELETE CASCADE), so the condition is repeated here.
      await manager.query(
        `DELETE FROM exemption_holder h
          WHERE h.household_id = $1 AND (h.person_id = $2 OR h.partner_person_id = $2)
            AND NOT EXISTS (SELECT 1 FROM exemption_year y
                             WHERE y.household_id = h.household_id AND y.holder_id = h.id)`,
        [householdId, id],
      );
      await manager.delete(Person, { householdId, id });
    });
  }

  /** The person under the lock of its household, after the access was checked again. */
  private async lockedPerson(record: RecordContext, manager: EntityManager): Promise<Person> {
    await this.records.requireLocked(record, 'exemption.write', manager);
    const person = await manager.findOneByOrFail(Person, {
      householdId: record.householdId,
      id: record.recordId,
    });
    if (person.userId !== null) throw isAccountOwner();
    return person;
  }

  private async read(manager: EntityManager, householdId: string, id: string): Promise<PersonDto> {
    const [row] = (await manager.query(`${PERSONS} AND p.id = $2`, [householdId, id])) as
      PersonRow[] | [];
    if (row === undefined) throw householdNotFound();
    return personDto(row);
  }
}
