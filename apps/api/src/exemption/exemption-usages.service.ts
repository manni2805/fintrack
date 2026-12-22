import {
  ACCOUNT_UNKNOWN,
  EXEMPTION_USAGE_RESTORE_MINUTES,
  ErrorCode,
  type ExemptionUsageCreateRequest,
  type ExemptionUsageUpdateRequest,
  exemptionUsageDateError,
  reachesExemptionNotice,
} from '@fintrack/shared';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { assertClientId } from '../common/client-id.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { violatedUniqueConstraint } from '../database/unique-violation.js';
import { householdNotFound } from '../households/access/household-access.js';
import { RecordAccess, type RecordContext } from '../households/access/record-access.js';
import { ApiException, fieldError } from '../http/api-exception.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import type {
  ExemptionUsageDto,
  ExemptionUsageListQueryDto,
  ExemptionUsagePageDto,
} from './dto/usage.dto.js';
import { ExemptionReading } from './exemption-reading.service.js';
import { ExemptionYearsService } from './exemption-years.service.js';

interface UsageRow {
  id: string;
  household_id: string;
  order_id: string;
  amount_cents: string;
  usage_date: string;
  note: string | null;
  account_id: string | null;
  created_at: Date;
}

const USAGE_COLUMNS = `u.id, u.household_id, u.order_id, u.amount_cents, u.usage_date::text,
                       u.note, u.account_id, u.created_at`;

const usageDto = (row: UsageRow): ExemptionUsageDto => ({
  id: row.id,
  householdId: row.household_id,
  orderId: row.order_id,
  amountCents: Number(row.amount_cents),
  usageDate: row.usage_date,
  note: row.note,
  accountId: row.account_id,
  createdAt: row.created_at.toISOString(),
});

/**
 * A usage as a reader through a share sees it: the account is one of a private household they have
 * no access to, so they do not learn that there is one (ADR 0011, exception).
 */
const forReader = (usage: ExemptionUsageDto): ExemptionUsageDto => ({ ...usage, accountId: null });

/** What a usage is about: its order with the tax year of the order's year. */
export interface UsageOrder {
  id: string;
  yearId: string;
  taxYear: number;
  amountCents: number;
}

/** The values of a usage that a request sets. */
export interface UsageValues {
  amountCents: number;
  usageDate: string;
  note: string | null;
  accountId: string | null;
}

const idConflict = () => new ApiException(409, ErrorCode.ID_CONFLICT);

/**
 * The usages of the exemption orders (S10, S12, B13, B14): interest or dividends a bank offset
 * against an order. The order is the cap: its active usages never exceed its amount. Every write
 * holds the lock of the household row and then of the year row, like the orders (ADR 0027), so two
 * requests cannot exceed an order together. Usages are not in the audit log.
 */
@Injectable()
export class ExemptionUsagesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly records: RecordAccess,
    private readonly years: ExemptionYearsService,
    private readonly reading: ExemptionReading,
    private readonly notifications: NotificationsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * One page of the active usages of a year, newest day first, then the newest record, with the sum
   * of all pages. The filters combine with AND, the values of one filter with OR; an order that is
   * not one of the year answers 404, like a path.
   */
  list(year: RecordContext, filter: ExemptionUsageListQueryDto): Promise<ExemptionUsagePageDto> {
    return this.reading.ofRecord(year, async (_, manager, current) => {
      const page = await this.page(manager, current, filter);
      return current.sharedInto === undefined
        ? page
        : { ...page, items: page.items.map(forReader) };
    });
  }

  private async page(
    manager: EntityManager,
    { householdId, recordId: yearId }: RecordContext,
    filter: ExemptionUsageListQueryDto,
  ): Promise<ExemptionUsagePageDto> {
    const orderIds = [...new Set((filter.orderId ?? []).map((id) => id.toLowerCase()))];
    if (orderIds.length > 0) {
      const [known] = (await manager.query(
        `SELECT count(*)::int AS count FROM exemption_order
          WHERE household_id = $1 AND exemption_year_id = $2 AND id = ANY($3::uuid[])`,
        [householdId, yearId, orderIds],
      )) as { count: number }[];
      if (known?.count !== orderIds.length) throw householdNotFound();
    }
    const where = `u.household_id = $1 AND u.deleted_at IS NULL
        AND u.order_id IN (SELECT o.id FROM exemption_order o
                            WHERE o.household_id = $1 AND o.exemption_year_id = $2)
        AND ($3::uuid[] IS NULL OR u.order_id = ANY($3::uuid[]))
        AND ($4::text[] IS NULL OR to_char(u.usage_date, 'YYYY-MM') = ANY($4::text[]))`;
    const parameters = [
      householdId,
      yearId,
      orderIds.length > 0 ? orderIds : null,
      filter.month ?? null,
    ];
    const [totals] = (await manager.query(
      `SELECT count(*)::int AS total, coalesce(sum(u.amount_cents), 0)::text AS sum_cents
         FROM exemption_usage u WHERE ${where}`,
      parameters,
    )) as { total: number; sum_cents: string }[];
    const page = filter.page ?? 1;
    const pageSize = filter.pageSize ?? 10;
    const rows = (await manager.query(
      `SELECT ${USAGE_COLUMNS} FROM exemption_usage u WHERE ${where}
        ORDER BY u.usage_date DESC, u.created_at DESC, u.id DESC
        OFFSET $5 LIMIT $6`,
      [...parameters, (page - 1) * pageSize, pageSize],
    )) as UsageRow[];
    return {
      items: rows.map(usageDto),
      total: totals?.total ?? 0,
      page,
      pageSize,
      sumCents: Number(totals?.sum_cents ?? 0),
    };
  }

  /** One usage; 404 if it was deleted since the guard found it. */
  read(record: RecordContext): Promise<ExemptionUsageDto> {
    return this.reading.ofRecord(
      record,
      async (_, manager, { householdId, recordId, sharedInto }) => {
        const usage = await this.requireUsage(manager, householdId, recordId);
        return sharedInto === undefined ? usage : forReader(usage);
      },
    );
  }

  /**
   * Records a usage of the order (B13). A repeated request of the same user finds its usage and
   * changes nothing (`created: false`); any other use of a known id is refused, also the id of a
   * deleted usage (ADR 0017).
   */
  async create(
    orderRecord: RecordContext,
    request: ExemptionUsageCreateRequest,
  ): Promise<{ usage: ExemptionUsageDto; created: boolean }> {
    const now = this.clock.now();
    assertClientId(request.id, now);
    const id = request.id.toLowerCase();
    const { householdId, userId } = orderRecord;
    const values: UsageValues = {
      amountCents: request.amountCents,
      usageDate: request.usageDate,
      note: request.note ?? null,
      accountId: request.accountId?.toLowerCase() ?? null,
    };
    try {
      return await this.dataSource.transaction(async (manager) => {
        await this.records.requireLocked(orderRecord, 'exemption.write', manager);
        const order = await this.requireOrder(manager, householdId, orderRecord.recordId);
        const [stored] = (await manager.query(
          `SELECT household_id, order_id, amount_cents, usage_date::text, note, account_id,
                  created_by, deleted_at
             FROM exemption_usage WHERE id = $1`,
          [id],
        )) as (UsageRow & { created_by: string | null; deleted_at: Date | null })[];
        if (stored !== undefined) {
          const repeated =
            stored.household_id === householdId &&
            stored.deleted_at === null &&
            stored.created_by === userId &&
            stored.order_id === order.id &&
            Number(stored.amount_cents) === values.amountCents &&
            stored.usage_date === values.usageDate &&
            stored.note === values.note &&
            stored.account_id === values.accountId;
          if (!repeated) throw idConflict();
          return { usage: await this.requireUsage(manager, householdId, id), created: false };
        }
        this.assertDate(values.usageDate, order.taxYear, now);
        await this.assertAccount(manager, householdId, values.accountId);
        const usedCents = await this.lockedUsed(manager, householdId, order);
        this.assertFits(order, usedCents, values.amountCents);
        await manager.query(
          `INSERT INTO exemption_usage (id, household_id, order_id, amount_cents, usage_date, note,
                                        account_id, created_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            id,
            householdId,
            order.id,
            values.amountCents,
            values.usageDate,
            values.note,
            values.accountId,
            userId,
            now,
          ],
        );
        await this.tell(manager, householdId, order, usedCents, usedCents + values.amountCents);
        return { usage: await this.requireUsage(manager, householdId, id), created: true };
      });
    } catch (error) {
      // The id exists in another household; inside this one the service has looked already.
      throw violatedUniqueConstraint(error) === 'pk_exemption_usage' ? idConflict() : error;
    }
  }

  /**
   * Edits a usage (B14); only the fields sent change, `null` removes the note or the account. The
   * order stays: a usage of another order is deleted and recorded again.
   */
  async update(
    record: RecordContext,
    request: ExemptionUsageUpdateRequest,
  ): Promise<ExemptionUsageDto> {
    const now = this.clock.now();
    const { householdId, recordId: id } = record;
    return this.dataSource.transaction(async (manager) => {
      await this.records.requireLocked(record, 'exemption.write', manager);
      const stored = await this.stored(manager, householdId, id);
      const order = await this.requireOrder(manager, householdId, stored.orderId);
      const values: UsageValues = {
        amountCents: request.amountCents ?? stored.amountCents,
        usageDate: request.usageDate ?? stored.usageDate,
        note: request.note === undefined ? stored.note : request.note,
        accountId:
          request.accountId === undefined
            ? stored.accountId
            : (request.accountId?.toLowerCase() ?? null),
      };
      if (request.usageDate !== undefined) this.assertDate(values.usageDate, order.taxYear, now);
      if (request.accountId !== undefined) {
        await this.assertAccount(manager, householdId, values.accountId);
      }
      const usedCents = await this.lockedUsed(manager, householdId, order, id);
      this.assertFits(order, usedCents, values.amountCents);
      await manager.query(
        `UPDATE exemption_usage SET amount_cents = $3, usage_date = $4, note = $5, account_id = $6
          WHERE household_id = $1 AND id = $2`,
        [householdId, id, values.amountCents, values.usageDate, values.note, values.accountId],
      );
      await this.tell(
        manager,
        householdId,
        order,
        usedCents + stored.amountCents,
        usedCents + values.amountCents,
      );
      return this.requireUsage(manager, householdId, id);
    });
  }

  /** Deletes a usage (B14): it is gone at once and can be restored for some minutes. */
  async delete(record: RecordContext): Promise<void> {
    const now = this.clock.now();
    await this.dataSource.transaction(async (manager) => {
      await this.records.requireLocked(record, 'exemption.write', manager);
      await manager.query(
        `UPDATE exemption_usage SET deleted_at = $3
          WHERE household_id = $1 AND id = $2 AND deleted_at IS NULL`,
        [record.householdId, record.recordId, now],
      );
    });
  }

  /**
   * Brings a deleted usage back (“Undo”, B14) within the undo window, if it still fits the order
   * (`409 RESTORE_NOT_POSSIBLE` otherwise). A usage that is not deleted is answered as it is.
   */
  async restore(record: RecordContext): Promise<ExemptionUsageDto> {
    const now = this.clock.now();
    const { householdId, recordId: id } = record;
    return this.dataSource.transaction(async (manager) => {
      await this.records.requireLocked(record, 'exemption.write', manager);
      const stored = await this.stored(manager, householdId, id);
      if (stored.deletedAt === null) return this.requireUsage(manager, householdId, id);
      if (now.getTime() - stored.deletedAt.getTime() > EXEMPTION_USAGE_RESTORE_MINUTES * 60_000) {
        throw new ApiException(409, ErrorCode.RESTORE_WINDOW_ENDED, {
          minutes: EXEMPTION_USAGE_RESTORE_MINUTES,
        });
      }
      const order = await this.requireOrder(manager, householdId, stored.orderId);
      const usedCents = await this.lockedUsed(manager, householdId, order);
      if (usedCents + stored.amountCents > order.amountCents) {
        throw new ApiException(409, ErrorCode.RESTORE_NOT_POSSIBLE);
      }
      await manager.query(
        'UPDATE exemption_usage SET deleted_at = NULL WHERE household_id = $1 AND id = $2',
        [householdId, id],
      );
      await this.tell(manager, householdId, order, usedCents, usedCents + stored.amountCents);
      return this.requireUsage(manager, householdId, id);
    });
  }

  /** `exemption80` when the used sum of the order went from below 80 % to 80 % or more. */
  private async tell(
    manager: EntityManager,
    householdId: string,
    order: UsageOrder,
    usedBefore: number,
    usedAfter: number,
  ): Promise<void> {
    const { amountCents } = order;
    const after = { usedCents: usedAfter, amountCents };
    if (reachesExemptionNotice({ usedCents: usedBefore, amountCents }, after)) {
      await this.notifications.exemption80(manager, householdId, order.id, after);
    }
  }

  /** A usage of the household as stored, deleted or not; 404 if there is none. */
  private async stored(
    manager: EntityManager,
    householdId: string,
    id: string,
  ): Promise<UsageValues & { orderId: string; deletedAt: Date | null }> {
    const [row] = (await manager.query(
      `SELECT order_id, amount_cents, usage_date::text, note, account_id, deleted_at
         FROM exemption_usage WHERE household_id = $1 AND id = $2`,
      [householdId, id],
    )) as (UsageRow & { deleted_at: Date | null })[];
    if (row === undefined) throw householdNotFound();
    return {
      orderId: row.order_id,
      amountCents: Number(row.amount_cents),
      usageDate: row.usage_date,
      note: row.note,
      accountId: row.account_id,
      deletedAt: row.deleted_at,
    };
  }

  /** 400 unless the day lies in the tax year of the order and not after today (Europe/Berlin). */
  assertDate(usageDate: string, taxYear: number, now: Date): void {
    const error = exemptionUsageDateError(usageDate, taxYear, now);
    if (error !== null) {
      throw fieldError('usageDate', error, error === 'DATE_IN_FUTURE' ? {} : { taxYear });
    }
  }

  /** `accountId: ACCOUNT_UNKNOWN` unless the account is one of the household. */
  async assertAccount(
    manager: EntityManager,
    householdId: string,
    accountId: string | null,
  ): Promise<void> {
    if (accountId === null) return;
    const rows = (await manager.query('SELECT 1 FROM account WHERE household_id = $1 AND id = $2', [
      householdId,
      accountId,
    ])) as unknown[];
    if (rows.length === 0) throw fieldError('accountId', ACCOUNT_UNKNOWN);
  }

  /**
   * The sum of the active usages of an order, without `exceptUsageId`, read under the lock of the
   * year row, which every write of the order or its usages takes after the household lock.
   */
  async lockedUsed(
    manager: EntityManager,
    householdId: string,
    order: UsageOrder,
    exceptUsageId: string | null = null,
  ): Promise<number> {
    await this.years.lockYear(manager, householdId, order.yearId);
    const [row] = (await manager.query(
      `SELECT coalesce(sum(amount_cents), 0)::text AS cents FROM exemption_usage
        WHERE household_id = $1 AND order_id = $2 AND deleted_at IS NULL
          AND id IS DISTINCT FROM $3::uuid`,
      [householdId, order.id, exceptUsageId],
    )) as { cents: string }[];
    return Number(row?.cents ?? 0);
  }

  /** 422 EXEMPTION_ORDER_EXCEEDED unless `amountCents` fits next to the other usages. */
  assertFits(order: UsageOrder, usedCents: number, amountCents: number): void {
    if (usedCents + amountCents > order.amountCents) {
      throw new ApiException(422, ErrorCode.EXEMPTION_ORDER_EXCEEDED, {
        orderCents: order.amountCents,
        usedCents,
      });
    }
  }

  /** The order of the household with the tax year of its year; 404 if it is gone. */
  async requireOrder(
    manager: EntityManager,
    householdId: string,
    orderId: string,
  ): Promise<UsageOrder> {
    const [row] = (await manager.query(
      `SELECT o.id, o.exemption_year_id, o.amount_cents, y.tax_year
         FROM exemption_order o
         JOIN exemption_year y ON y.household_id = o.household_id AND y.id = o.exemption_year_id
        WHERE o.household_id = $1 AND o.id = $2`,
      [householdId, orderId],
    )) as { id: string; exemption_year_id: string; amount_cents: string; tax_year: number }[];
    if (row === undefined) throw householdNotFound();
    return {
      id: row.id,
      yearId: row.exemption_year_id,
      taxYear: row.tax_year,
      amountCents: Number(row.amount_cents),
    };
  }

  /** An active usage of the household for a response; 404 if there is none. */
  async requireUsage(
    manager: EntityManager,
    householdId: string,
    id: string,
  ): Promise<ExemptionUsageDto> {
    const [row] = (await manager.query(
      `SELECT ${USAGE_COLUMNS} FROM exemption_usage u
        WHERE u.household_id = $1 AND u.id = $2 AND u.deleted_at IS NULL`,
      [householdId, id],
    )) as UsageRow[];
    if (row === undefined) throw householdNotFound();
    return usageDto(row);
  }
}
