import {
  ErrorCode,
  type ExemptionAllowanceInfo,
  type ExemptionYearCreateRequest,
  PERSON_UNKNOWN,
  assessmentOf,
  canPerform,
  exemptionTaxYears,
  isBankKey,
  isExemptionTaxYear,
} from '@fintrack/shared';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { assertClientId } from '../common/client-id.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { uuidv7 } from '../common/uuid.js';
import { violatedUniqueConstraint } from '../database/unique-violation.js';
import {
  HouseholdAccess,
  type HouseholdContext,
  MEMBERSHIP_COLUMNS,
  type MembershipRow,
  householdNotFound,
  membershipOf,
} from '../households/access/household-access.js';
import { RecordAccess, type RecordContext } from '../households/access/record-access.js';
import { ApiException, fieldError } from '../http/api-exception.js';
import type {
  ExemptionBanksResponseDto,
  ExemptionHolderDto,
  ExemptionYearDetailDto,
  ExemptionYearDto,
} from './dto/exemption.dto.js';
import { ExemptionReader, allowanceOf, readAllowances } from './exemption-reader.js';
import { requireOwningHousehold } from './owning-household.js';

/** A year of the household for a response; 404 if it is gone. */
export async function requireYear(
  reader: ExemptionReader,
  id: string,
): Promise<ExemptionYearDetailDto> {
  const year = await reader.year(id);
  if (year === undefined) throw householdNotFound();
  return year;
}

const idConflict = () => new ApiException(409, ErrorCode.ID_CONFLICT);
export const yearExists = () => new ApiException(409, ErrorCode.EXEMPTION_YEAR_EXISTS);

/** Sorted, so two lists of the same persons compare equal. */
export const personSet = (personIds: readonly string[]) =>
  personIds.map((id) => id.toLowerCase()).sort();

/**
 * What a write that broke a unique rule means. The household lock makes writes wait for each other,
 * so these are the last line behind the checks of the services.
 */
export function exemptionWriteError(error: unknown): unknown {
  switch (violatedUniqueConstraint(error)) {
    case 'pk_exemption_year':
    case 'pk_exemption_order':
      return idConflict();
    case 'uq_exemption_year_person_person_id_tax_year':
    case 'uq_exemption_year_holder_id_tax_year':
      return yearExists();
    case 'uq_exemption_order_exemption_year_id_bank':
      return new ApiException(409, ErrorCode.EXEMPTION_BANK_TAKEN);
    default:
      return error;
  }
}

/**
 * The exemption years of the managing user's private household and what they need: holders and
 * allowances (S09, B15; ADR 0002, ADR 0027). Writes hold the lock of the household row, after the
 * access was checked again (ADR 0011).
 */
@Injectable()
export class ExemptionYearsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly access: HouseholdAccess,
    private readonly records: RecordAccess,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Every allowance row; the latest one up to a tax year applies to it. */
  allowances(): Promise<ExemptionAllowanceInfo[]> {
    return readAllowances(this.dataSource.manager);
  }

  /** The holders the household sees with their persons: its own, or those shared into it. */
  holders(household: HouseholdContext): Promise<ExemptionHolderDto[]> {
    return this.readAs(household, (reader) => reader.holders());
  }

  /**
   * Reads what the household sees. For a shared one the membership and the switch are checked again
   * in the snapshot (REPEATABLE READ) all the data comes from, so nothing shows that was no longer
   * shared, or not shared yet, at that moment (ADR 0011, exception).
   */
  private readAs<T>(
    { householdId, membership, userId }: HouseholdContext,
    read: (reader: ExemptionReader) => Promise<T>,
  ): Promise<T> {
    if (membership.isPrivate) {
      return read(new ExemptionReader(this.dataSource.manager, householdId));
    }
    return this.dataSource.transaction('REPEATABLE READ', async (manager) => {
      await this.access.require(userId, householdId, 'exemption.read', manager);
      return read(new ExemptionReader(manager, householdId, 'shared'));
    });
  }

  /**
   * The banks B12 offers first (ADR 0027, point 4): the bank keys of every account the user may see
   * in any of their households, as the accounts list decides (`accounts.read`: the accounts shared
   * or the user an admin). Accounts without a bank of the catalogue are left out.
   */
  async banks({ membership, userId }: HouseholdContext): Promise<ExemptionBanksResponseDto> {
    requireOwningHousehold(membership);
    const memberships = (await this.dataSource.query(
      `SELECT h.id, ${MEMBERSHIP_COLUMNS}
         FROM household_member m JOIN household h ON h.id = m.household_id
        WHERE m.user_id = $1`,
      [userId],
    )) as (MembershipRow & { id: string })[];
    const visible = memberships
      .filter((row) => canPerform(membershipOf(row), 'accounts.read'))
      .map(({ id }) => id);
    const rows = (await this.dataSource.query(
      `SELECT bank_key FROM account
        WHERE household_id = ANY($1::uuid[]) AND bank_key IS NOT NULL
        GROUP BY bank_key
        ORDER BY bank_key COLLATE "C"`,
      [visible],
    )) as { bank_key: string }[];
    return { bankKeys: rows.map(({ bank_key }) => bank_key).filter(isBankKey) };
  }

  /** The years the household sees, of one tax year or all, by tax year and age. */
  list(household: HouseholdContext, taxYear?: number): Promise<ExemptionYearDto[]> {
    return this.readAs(household, (reader) => reader.years({ taxYear }));
  }

  /** One year with its orders; 404 if it was deleted since the guard found it. */
  async read({ householdId, recordId }: RecordContext): Promise<ExemptionYearDetailDto> {
    const year = await new ExemptionReader(this.dataSource.manager, householdId).year(recordId);
    if (year === undefined) throw householdNotFound();
    return year;
  }

  /**
   * Starts an exemption year for one person or a couple (S09, B15); the holder is found or created.
   * A repeated request finds its year and creates nothing (`created: false`).
   */
  async create(
    { householdId, userId }: HouseholdContext,
    request: ExemptionYearCreateRequest,
  ): Promise<{ year: ExemptionYearDetailDto; created: boolean }> {
    const now = this.clock.now();
    assertClientId(request.id, now);
    this.assertTaxYear(request.taxYear);
    const id = request.id.toLowerCase();
    const personIds = personSet(request.personIds);
    try {
      return await this.dataSource.transaction(async (manager) => {
        await this.access.require(userId, householdId, 'exemption.write', manager, { lock: true });
        const reader = new ExemptionReader(manager, householdId);
        const stored = await this.yearPersons(manager, householdId, id);
        if (stored !== undefined) {
          const repeated =
            stored.taxYear === request.taxYear && stored.personIds.join() === personIds.join();
          if (!repeated) throw idConflict();
          return { year: await requireYear(reader, id), created: false };
        }
        await this.assertPersons(manager, householdId, personIds);
        if (await this.haveYear(manager, householdId, personIds, request.taxYear)) {
          throw yearExists();
        }
        const holderId = await this.holderFor(manager, householdId, userId, request.personIds);
        await manager.query(
          `INSERT INTO exemption_year (id, household_id, holder_id, tax_year, created_at)
           VALUES ($1, $2, $3, $4, $5)`,
          [id, householdId, holderId, request.taxYear, now],
        );
        await this.insertYearPersons(manager, householdId, id, request.taxYear, personIds);
        return { year: await requireYear(reader, id), created: true };
      });
    } catch (error) {
      throw exemptionWriteError(error);
    }
  }

  /**
   * Changes the assessment of a year (B15): the year moves to the holder of the persons, found or
   * created, with its orders. A new person must not have a year of the tax year (no merge, ADR 0027,
   * point 5), and the orders must fit the new allowance.
   */
  async assess(
    record: RecordContext,
    requested: readonly string[],
  ): Promise<ExemptionYearDetailDto> {
    const { householdId, recordId: id, userId } = record;
    try {
      return await this.dataSource.transaction(async (manager) => {
        await this.records.requireLocked(record, 'exemption.write', manager);
        const reader = new ExemptionReader(manager, householdId);
        const stored = await this.yearPersons(manager, householdId, id);
        if (stored === undefined) throw householdNotFound();
        const personIds = personSet(requested);
        if (stored.personIds.join() === personIds.join()) return requireYear(reader, id);
        await this.assertPersons(manager, householdId, personIds);
        const newcomers = personIds.filter((person) => !stored.personIds.includes(person));
        if (await this.haveYear(manager, householdId, newcomers, stored.taxYear, id)) {
          throw new ApiException(409, ErrorCode.EXEMPTION_PARTNER_HAS_YEAR);
        }
        const allowanceCents = allowanceOf(
          await readAllowances(manager),
          stored.taxYear,
          assessmentOf(personIds),
        );
        const distributedCents = await this.lockedSum(manager, householdId, id);
        if (distributedCents > allowanceCents) {
          throw new ApiException(422, ErrorCode.EXEMPTION_ALLOWANCE_EXCEEDED, {
            allowanceCents,
            distributedCents,
          });
        }
        const holderId = await this.holderFor(manager, householdId, userId, requested);
        await manager.query(
          'UPDATE exemption_year SET holder_id = $3 WHERE household_id = $1 AND id = $2',
          [householdId, id, holderId],
        );
        await manager.query(
          'DELETE FROM exemption_year_person WHERE household_id = $1 AND exemption_year_id = $2',
          [householdId, id],
        );
        await this.insertYearPersons(manager, householdId, id, stored.taxYear, personIds);
        return requireYear(reader, id);
      });
    } catch (error) {
      throw exemptionWriteError(error);
    }
  }

  /**
   * The sum of a year's orders under the lock of the year row, which every change of its orders
   * takes first: no other request can change the sum until the transaction ends.
   */
  async lockedSum(manager: EntityManager, householdId: string, yearId: string): Promise<number> {
    await this.lockYear(manager, householdId, yearId);
    const [row] = (await manager.query(
      `SELECT coalesce(sum(amount_cents), 0) AS cents FROM exemption_order
        WHERE household_id = $1 AND exemption_year_id = $2`,
      [householdId, yearId],
    )) as { cents: string }[];
    return Number(row?.cents ?? 0);
  }

  /**
   * Locks the year row until the transaction ends. Every change of the orders of a year or of their
   * usages takes it after the lock of the household row, so sums read afterwards stay true.
   */
  async lockYear(manager: EntityManager, householdId: string, yearId: string): Promise<void> {
    await manager.query(
      'SELECT 1 FROM exemption_year WHERE household_id = $1 AND id = $2 FOR UPDATE',
      [householdId, yearId],
    );
  }

  /**
   * Takes the orders of a year over into the next tax year of the same holder (S09; ADR 0027,
   * point 2): bank and amount, into a year that is created if it is missing and must have no
   * orders. Marks the year as rolled over. Answers the next year.
   */
  async rollover(record: RecordContext): Promise<ExemptionYearDetailDto> {
    const { householdId, recordId: id } = record;
    try {
      return await this.dataSource.transaction(async (manager) => {
        await this.records.requireLocked(record, 'exemption.write', manager);
        const [source] = (await manager.query(
          `SELECT holder_id, tax_year FROM exemption_year WHERE household_id = $1 AND id = $2`,
          [householdId, id],
        )) as { holder_id: string; tax_year: number }[];
        if (source === undefined) throw householdNotFound();
        const taxYear = source.tax_year + 1;
        this.assertTaxYear(taxYear);
        const sourceCents = await this.lockedSum(manager, householdId, id);
        const [found] = (await manager.query(
          'SELECT id FROM exemption_year WHERE household_id = $1 AND holder_id = $2 AND tax_year = $3',
          [householdId, source.holder_id, taxYear],
        )) as { id: string }[];
        const [holder] = (await manager.query(
          'SELECT person_id, partner_person_id FROM exemption_holder WHERE household_id = $1 AND id = $2',
          [householdId, source.holder_id],
        )) as { person_id: string; partner_person_id: string | null }[];
        if (holder === undefined) throw householdNotFound();
        const personIds = personSet(
          [holder.person_id, holder.partner_person_id].filter((person) => person !== null),
        );
        let nextId: string;
        if (found === undefined) {
          if (await this.haveYear(manager, householdId, personIds, taxYear)) throw yearExists();
          const now = this.clock.now();
          nextId = uuidv7(now);
          await manager.query(
            `INSERT INTO exemption_year (id, household_id, holder_id, tax_year, created_at)
             VALUES ($1, $2, $3, $4, $5)`,
            [nextId, householdId, source.holder_id, taxYear, now],
          );
          await this.insertYearPersons(manager, householdId, nextId, taxYear, personIds);
        } else {
          nextId = found.id;
          if ((await this.lockedSum(manager, householdId, nextId)) > 0) {
            throw new ApiException(409, ErrorCode.EXEMPTION_YEAR_HAS_ORDERS);
          }
        }
        const allowanceCents = allowanceOf(
          await readAllowances(manager),
          taxYear,
          assessmentOf(personIds),
        );
        if (sourceCents > allowanceCents) {
          throw new ApiException(422, ErrorCode.EXEMPTION_ALLOWANCE_EXCEEDED, {
            allowanceCents,
            distributedCents: sourceCents,
          });
        }
        const orders = await new ExemptionReader(manager, householdId).orders(id);
        for (const [index, order] of orders.entries()) {
          // A millisecond apart, so the copies keep the order of the originals.
          const createdAt = new Date(this.clock.now().getTime() + index);
          await manager.query(
            `INSERT INTO exemption_order (id, household_id, exemption_year_id, bank_key, bank_name,
                                          amount_cents, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [
              uuidv7(createdAt),
              householdId,
              nextId,
              order.bankKey,
              order.bankName,
              order.amountCents,
              createdAt,
            ],
          );
        }
        await manager.query(
          'UPDATE exemption_year SET rolled_over = true WHERE household_id = $1 AND id = $2',
          [householdId, id],
        );
        return requireYear(new ExemptionReader(manager, householdId), nextId);
      });
    } catch (error) {
      throw exemptionWriteError(error);
    }
  }

  /** Deletes a year without orders, for good (B15: “delete them first”). The holder stays. */
  async delete(record: RecordContext): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await this.records.requireLocked(record, 'exemption.write', manager);
      const { householdId, recordId: id } = record;
      const orders = (await manager.query(
        'SELECT 1 FROM exemption_order WHERE household_id = $1 AND exemption_year_id = $2 LIMIT 1',
        [householdId, id],
      )) as unknown[];
      if (orders.length > 0) throw new ApiException(409, ErrorCode.EXEMPTION_YEAR_HAS_ORDERS);
      await manager.query('DELETE FROM exemption_year WHERE household_id = $1 AND id = $2', [
        householdId,
        id,
      ]);
    });
  }

  /** 422 unless the tax year can be chosen now (ADR 0027, point 2). */
  assertTaxYear(taxYear: number): void {
    const now = this.clock.now();
    if (!isExemptionTaxYear(taxYear, now)) {
      const { min, max } = exemptionTaxYears(now);
      throw new ApiException(422, ErrorCode.EXEMPTION_TAX_YEAR_OUT_OF_RANGE, {
        minTaxYear: min,
        maxTaxYear: max,
      });
    }
  }

  /** The tax year and the sorted persons of a stored year of the household. */
  async yearPersons(
    manager: EntityManager,
    householdId: string,
    id: string,
  ): Promise<{ taxYear: number; personIds: string[] } | undefined> {
    const rows = (await manager.query(
      `SELECT y.tax_year, p.person_id
         FROM exemption_year y
         JOIN exemption_year_person p ON p.exemption_year_id = y.id
        WHERE y.household_id = $1 AND y.id = $2
        ORDER BY p.person_id`,
      [householdId, id],
    )) as { tax_year: number; person_id: string }[];
    const [first] = rows;
    if (first === undefined) {
      // A year of another household: its id is taken all the same.
      const elsewhere = (await manager.query('SELECT 1 FROM exemption_year WHERE id = $1', [
        id,
      ])) as unknown[];
      return elsewhere.length > 0 ? { taxYear: Number.NaN, personIds: [] } : undefined;
    }
    return { taxYear: first.tax_year, personIds: rows.map((row) => row.person_id) };
  }

  /** 400 `personIds: PERSON_UNKNOWN` unless every person is in the household. */
  async assertPersons(
    manager: EntityManager,
    householdId: string,
    personIds: readonly string[],
  ): Promise<void> {
    const [row] = (await manager.query(
      'SELECT count(*)::int AS known FROM person WHERE household_id = $1 AND id = ANY($2::uuid[])',
      [householdId, personIds],
    )) as { known: number }[];
    if (row?.known !== personIds.length) throw fieldError('personIds', PERSON_UNKNOWN);
  }

  /** Whether one of the persons has a year of the tax year, other than `exceptYearId`. */
  async haveYear(
    manager: EntityManager,
    householdId: string,
    personIds: readonly string[],
    taxYear: number,
    exceptYearId: string | null = null,
  ): Promise<boolean> {
    const rows = (await manager.query(
      `SELECT 1 FROM exemption_year_person
        WHERE household_id = $1 AND person_id = ANY($2::uuid[]) AND tax_year = $3
          AND exemption_year_id IS DISTINCT FROM $4::uuid
        LIMIT 1`,
      [householdId, personIds, taxYear, exceptYearId],
    )) as unknown[];
    return rows.length > 0;
  }

  /**
   * The holder of exactly these persons, created if there is none. The first person given is the
   * holder's first person; a found holder keeps its order.
   */
  async holderFor(
    manager: EntityManager,
    householdId: string,
    userId: string,
    personIds: readonly string[],
  ): Promise<string> {
    const [person, partner = null] = personIds.map((id) => id.toLowerCase()) as [string, string?];
    const [found] = (await manager.query(
      `SELECT id FROM exemption_holder
        WHERE household_id = $1
          AND least(person_id, partner_person_id) = least($2::uuid, $3::uuid)
          AND greatest(person_id, partner_person_id) = greatest($2::uuid, $3::uuid)`,
      [householdId, person, partner],
    )) as { id: string }[];
    if (found !== undefined) return found.id;
    const now = this.clock.now();
    const id = uuidv7(now);
    await manager.query(
      `INSERT INTO exemption_holder (id, household_id, person_id, partner_person_id, created_by,
                                     created_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, householdId, person, partner, userId, now],
    );
    return id;
  }

  /** The rows that tie the persons to their year (checked against the holder at the commit). */
  async insertYearPersons(
    manager: EntityManager,
    householdId: string,
    yearId: string,
    taxYear: number,
    personIds: readonly string[],
  ): Promise<void> {
    await manager.query(
      `INSERT INTO exemption_year_person (household_id, exemption_year_id, person_id, tax_year)
       SELECT $1, $2, person_id, $3 FROM unnest($4::uuid[]) AS person_id`,
      [householdId, yearId, taxYear, personIds],
    );
  }
}
