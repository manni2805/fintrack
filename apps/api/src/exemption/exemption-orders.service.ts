import {
  BANK_KEY_AND_NAME,
  ErrorCode,
  type ExemptionOrderCreateRequest,
  type ExemptionOrderUpdateRequest,
  assessmentOf,
  reachesExemptionNotice,
} from '@fintrack/shared';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { assertClientId } from '../common/client-id.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { householdNotFound } from '../households/access/household-access.js';
import { RecordAccess, type RecordContext } from '../households/access/record-access.js';
import { ApiException, fieldError } from '../http/api-exception.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import type { ExemptionOrderDto } from './dto/exemption.dto.js';
import { ExemptionReader, allowanceOf, readAllowances } from './exemption-reader.js';
import { ExemptionReading } from './exemption-reading.service.js';
import { ExemptionYearsService, exemptionWriteError } from './exemption-years.service.js';

type Bank = Pick<ExemptionOrderDto, 'bankKey' | 'bankName'>;

/** Exactly one bank: one of the catalogue or an own one (ADR 0027, point 4). */
function assertOneBank({ bankKey, bankName }: Bank): void {
  if (bankKey !== null && bankName !== null) throw fieldError('bankName', BANK_KEY_AND_NAME);
  if (bankKey === null && bankName === null) throw fieldError('bankKey', 'IS_NOT_EMPTY');
}

interface StoredOrder extends Bank {
  yearId: string;
  amountCents: number;
}

/**
 * The exemption orders of a year (S09, B12). Every change of the orders holds the lock of the
 * household row and then of the year row, so the sum of a year never exceeds its allowance
 * (ADR 0027, point 3).
 */
@Injectable()
export class ExemptionOrdersService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly records: RecordAccess,
    private readonly years: ExemptionYearsService,
    private readonly reading: ExemptionReading,
    private readonly notifications: NotificationsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** One order; 404 if it was deleted since the guard found it. */
  read(record: RecordContext): Promise<ExemptionOrderDto> {
    return this.reading.ofRecord(record, (_, manager, { householdId, recordId }) =>
      this.requireOrder(manager, householdId, recordId),
    );
  }

  /**
   * Creates an order of the year. A repeated request finds its order and creates nothing
   * (`created: false`).
   */
  async create(
    year: RecordContext,
    request: ExemptionOrderCreateRequest,
  ): Promise<{ order: ExemptionOrderDto; created: boolean }> {
    const now = this.clock.now();
    assertClientId(request.id, now);
    const id = request.id.toLowerCase();
    const bank: Bank = { bankKey: request.bankKey ?? null, bankName: request.bankName ?? null };
    assertOneBank(bank);
    const { householdId, recordId: yearId } = year;
    try {
      return await this.dataSource.transaction(async (manager) => {
        await this.records.requireLocked(year, 'exemption.write', manager);
        const existing = await this.stored(manager, householdId, id);
        if (existing !== undefined) {
          const repeated =
            existing.yearId === yearId &&
            existing.bankKey === bank.bankKey &&
            existing.bankName === bank.bankName &&
            existing.amountCents === request.amountCents;
          if (!repeated) throw new ApiException(409, ErrorCode.ID_CONFLICT);
          return { order: await this.requireOrder(manager, householdId, id), created: false };
        }
        await this.assertFits(manager, householdId, yearId, request.amountCents);
        await manager.query(
          `INSERT INTO exemption_order (id, household_id, exemption_year_id, bank_key, bank_name,
                                        amount_cents, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [id, householdId, yearId, bank.bankKey, bank.bankName, request.amountCents, now],
        );
        return { order: await this.requireOrder(manager, householdId, id), created: true };
      });
    } catch (error) {
      throw exemptionWriteError(error);
    }
  }

  /** Changes the bank or the amount of an order. */
  async update(
    record: RecordContext,
    request: ExemptionOrderUpdateRequest,
  ): Promise<ExemptionOrderDto> {
    const { householdId, recordId: id } = record;
    try {
      return await this.dataSource.transaction(async (manager) => {
        await this.records.requireLocked(record, 'exemption.write', manager);
        const order = await this.stored(manager, householdId, id);
        if (order === undefined) throw householdNotFound();
        const {
          bankKey = order.bankKey,
          bankName = order.bankName,
          amountCents = order.amountCents,
        } = request;
        assertOneBank({ bankKey, bankName });
        await this.assertFits(manager, householdId, order.yearId, amountCents - order.amountCents);
        const usedCents = await this.usedCents(manager, householdId, id);
        if (amountCents < usedCents) {
          throw new ApiException(422, ErrorCode.EXEMPTION_ORDER_BELOW_USAGE, { usedCents });
        }
        await manager.query(
          `UPDATE exemption_order SET bank_key = $3, bank_name = $4, amount_cents = $5
            WHERE household_id = $1 AND id = $2`,
          [householdId, id, bankKey, bankName, amountCents],
        );
        const after = { usedCents, amountCents };
        if (reachesExemptionNotice({ usedCents, amountCents: order.amountCents }, after)) {
          await this.notifications.exemption80(manager, householdId, id, after);
        }
        return this.requireOrder(manager, householdId, id);
      });
    } catch (error) {
      throw exemptionWriteError(error);
    }
  }

  /**
   * Deletes an order for good, only without active usages; its deleted usages, which wait for the
   * purge, go with it.
   */
  async delete(record: RecordContext): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await this.records.requireLocked(record, 'exemption.write', manager);
      const order = await this.stored(manager, record.householdId, record.recordId);
      if (order === undefined) throw householdNotFound();
      await this.years.lockYear(manager, record.householdId, order.yearId);
      if ((await this.usedCents(manager, record.householdId, record.recordId)) > 0) {
        throw new ApiException(409, ErrorCode.EXEMPTION_ORDER_HAS_USAGES);
      }
      await manager.query('DELETE FROM exemption_usage WHERE household_id = $1 AND order_id = $2', [
        record.householdId,
        record.recordId,
      ]);
      await manager.query('DELETE FROM exemption_order WHERE household_id = $1 AND id = $2', [
        record.householdId,
        record.recordId,
      ]);
      await this.notifications.forget(manager, record.householdId, { orderId: record.recordId });
    });
  }

  /**
   * 422 EXEMPTION_ALLOWANCE_EXCEEDED unless the orders of the year, changed by `deltaCents`, fit
   * its allowance. Reads the sum under the lock of the year row.
   */
  private async assertFits(
    manager: EntityManager,
    householdId: string,
    yearId: string,
    deltaCents: number,
  ): Promise<void> {
    const distributedCents =
      (await this.years.lockedSum(manager, householdId, yearId)) + deltaCents;
    const year = await this.years.yearPersons(manager, householdId, yearId);
    if (year === undefined) throw householdNotFound();
    const allowanceCents = allowanceOf(
      await readAllowances(manager),
      year.taxYear,
      assessmentOf(year.personIds),
    );
    if (distributedCents > allowanceCents) {
      throw new ApiException(422, ErrorCode.EXEMPTION_ALLOWANCE_EXCEEDED, {
        allowanceCents,
        distributedCents,
      });
    }
  }

  /** The sum of the active usages of an order; read under the lock of its year. */
  private async usedCents(
    manager: EntityManager,
    householdId: string,
    id: string,
  ): Promise<number> {
    const [row] = (await manager.query(
      `SELECT coalesce(sum(amount_cents), 0)::text AS cents FROM exemption_usage
        WHERE household_id = $1 AND order_id = $2 AND deleted_at IS NULL`,
      [householdId, id],
    )) as { cents: string }[];
    return Number(row?.cents ?? 0);
  }

  /** An order by id, in this household or (as a taken id) in another one. */
  private async stored(
    manager: EntityManager,
    householdId: string,
    id: string,
  ): Promise<StoredOrder | undefined> {
    const [row] = (await manager.query(
      `SELECT household_id, exemption_year_id, bank_key, bank_name, amount_cents
         FROM exemption_order WHERE id = $1`,
      [id],
    )) as {
      household_id: string;
      exemption_year_id: string;
      bank_key: Bank['bankKey'];
      bank_name: string | null;
      amount_cents: string;
    }[];
    if (row === undefined) return undefined;
    // An order of another household: the id is taken, and nothing of it is shown.
    if (row.household_id !== householdId) {
      return { yearId: '', bankKey: null, bankName: null, amountCents: Number.NaN };
    }
    return {
      yearId: row.exemption_year_id,
      bankKey: row.bank_key,
      bankName: row.bank_name,
      amountCents: Number(row.amount_cents),
    };
  }

  private async requireOrder(
    manager: EntityManager,
    householdId: string,
    id: string,
  ): Promise<ExemptionOrderDto> {
    const [row] = (await manager.query(
      'SELECT exemption_year_id FROM exemption_order WHERE household_id = $1 AND id = $2',
      [householdId, id],
    )) as { exemption_year_id: string }[];
    if (row === undefined) throw householdNotFound();
    const [order] = await new ExemptionReader(manager, householdId).orders(
      row.exemption_year_id,
      id,
    );
    if (order === undefined) throw householdNotFound();
    return order;
  }
}
