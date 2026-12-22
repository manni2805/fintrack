import {
  type ExemptionAllowanceInfo,
  type ExemptionAssessment,
  exemptionAllowanceCents,
} from '@fintrack/shared';
import type { EntityManager } from 'typeorm';
import type {
  ExemptionHolderDto,
  ExemptionOrderDto,
  ExemptionYearDetailDto,
  ExemptionYearDto,
} from './dto/exemption.dto.js';

interface HolderRow {
  id: string;
  household_id: string;
  person_id: string;
  partner_person_id: string | null;
}

interface YearRow {
  id: string;
  household_id: string;
  holder_id: string;
  tax_year: number;
  rolled_over: boolean;
  created_at: Date;
  distributed_cents: string;
  used_cents: string;
  order_count: number;
}

interface OrderRow {
  id: string;
  household_id: string;
  exemption_year_id: string;
  bank_key: ExemptionOrderDto['bankKey'];
  bank_name: string | null;
  amount_cents: string;
  used_cents: string;
  created_at: Date;
}

/** The sum of the active usages of the order `o`, as text. */
const USED_CENTS = `(SELECT coalesce(sum(u.amount_cents), 0) FROM exemption_usage u
                     WHERE u.household_id = o.household_id AND u.order_id = o.id
                       AND u.deleted_at IS NULL)`;

/** The allowance rows, oldest first (reference data, the same for every household). */
export async function readAllowances(manager: EntityManager): Promise<ExemptionAllowanceInfo[]> {
  const rows = (await manager.query(
    `SELECT tax_year, single_cents, joint_cents FROM exemption_allowance ORDER BY tax_year`,
  )) as { tax_year: number; single_cents: string; joint_cents: string }[];
  return rows.map((row) => ({
    taxYear: row.tax_year,
    singleCents: Number(row.single_cents),
    jointCents: Number(row.joint_cents),
  }));
}

/** The allowance of a tax year; every allowed tax year has one (the first row is 2009). */
export function allowanceOf(
  allowances: readonly ExemptionAllowanceInfo[],
  taxYear: number,
  assessment: ExemptionAssessment,
): number {
  const cents = exemptionAllowanceCents(allowances, taxYear, assessment);
  if (cents === undefined) throw new Error(`No exemption allowance for ${taxYear}`);
  return cents;
}

export const orderDto = (row: OrderRow): ExemptionOrderDto => ({
  id: row.id,
  householdId: row.household_id,
  exemptionYearId: row.exemption_year_id,
  bankKey: row.bank_key,
  bankName: row.bank_name,
  amountCents: Number(row.amount_cents),
  usedCents: Number(row.used_cents),
  createdAt: row.created_at.toISOString(),
});

/** A holder that is read through a share, with the household that owns it (ADR 0011, exception). */
export interface SharedHolder {
  id: string;
  householdId: string;
  /** The managing user's name; `undefined` when they read their own holder. */
  sharedByName: string | undefined;
}

/**
 * Reads exemption data for the responses (S09). Every query is scoped by the owning household, and
 * for a read through a share also by the holders shared; the caller has checked the access.
 */
export class ExemptionReader {
  private names?: Map<string, string>;
  /** The owning households: one, or those of the shared holders. */
  private readonly householdIds: string[];
  /** `null`: every holder of the household. */
  private readonly shared: ReadonlyMap<string, SharedHolder> | null;

  /** `scope` is the owning household itself, or the holders that are shared. */
  constructor(
    private readonly manager: EntityManager,
    scope: string | readonly SharedHolder[],
  ) {
    if (typeof scope === 'string') {
      this.householdIds = [scope];
      this.shared = null;
    } else {
      this.householdIds = [...new Set(scope.map((holder) => holder.householdId))];
      this.shared = new Map(scope.map((holder) => [holder.id, holder]));
    }
  }

  private get holderIds(): string[] | null {
    return this.shared === null ? null : [...this.shared.keys()];
  }

  /** The holders, oldest first, with the names of their persons. */
  async holders(): Promise<ExemptionHolderDto[]> {
    const rows = (await this.manager.query(
      `SELECT id, household_id, person_id, partner_person_id FROM exemption_holder
        WHERE household_id = ANY($1::uuid[]) AND ($2::uuid[] IS NULL OR id = ANY($2::uuid[]))
        ORDER BY created_at, id`,
      [this.householdIds, this.holderIds],
    )) as HolderRow[];
    const names = await this.personNames();
    return rows.map((row) => {
      const ids = [row.person_id, row.partner_person_id].filter((id) => id !== null);
      return {
        id: row.id,
        householdId: row.household_id,
        assessment: row.partner_person_id === null ? 'single' : 'joint',
        persons: ids.map((id) => ({ id, name: names.get(id) ?? '' })),
        sharedByName: this.shared?.get(row.id)?.sharedByName,
      };
    });
  }

  /** The years with their holder, allowance and sums: of one tax year, or one year by id. */
  async years(filter: { taxYear?: number; id?: string } = {}): Promise<ExemptionYearDto[]> {
    const rows = (await this.manager.query(
      `SELECT y.id, y.household_id, y.holder_id, y.tax_year, y.rolled_over, y.created_at,
              coalesce(sum(o.amount_cents), 0) AS distributed_cents,
              coalesce(sum(${USED_CENTS}), 0) AS used_cents,
              count(o.id)::int AS order_count
         FROM exemption_year y
         LEFT JOIN exemption_order o
           ON o.household_id = y.household_id AND o.exemption_year_id = y.id
        WHERE y.household_id = ANY($1::uuid[])
          AND ($4::uuid[] IS NULL OR y.holder_id = ANY($4::uuid[]))
          AND ($2::int IS NULL OR y.tax_year = $2::int)
          AND ($3::uuid IS NULL OR y.id = $3::uuid)
        GROUP BY y.id
        ORDER BY y.tax_year, y.created_at, y.id`,
      [this.householdIds, filter.taxYear ?? null, filter.id ?? null, this.holderIds],
    )) as YearRow[];
    if (rows.length === 0) return [];
    const holders = new Map((await this.holders()).map((holder) => [holder.id, holder]));
    const allowances = await readAllowances(this.manager);
    return rows.map((row) => {
      const holder = holders.get(row.holder_id);
      if (holder === undefined) throw new Error('An exemption year without its holder');
      return {
        id: row.id,
        householdId: row.household_id,
        taxYear: row.tax_year,
        holder,
        allowanceCents: allowanceOf(allowances, row.tax_year, holder.assessment),
        distributedCents: Number(row.distributed_cents),
        usedCents: Number(row.used_cents),
        orderCount: row.order_count,
        rolledOver: row.rolled_over,
        createdAt: row.created_at.toISOString(),
      };
    });
  }

  /** One year with its orders, or `undefined` if it is not in the household. */
  async year(id: string): Promise<ExemptionYearDetailDto | undefined> {
    const [year] = await this.years({ id });
    if (year === undefined) return undefined;
    return { ...year, orders: await this.orders(id) };
  }

  /** The orders of a year in the order they were created. */
  async orders(yearId: string, orderId?: string): Promise<ExemptionOrderDto[]> {
    const rows = (await this.manager.query(
      `SELECT o.id, o.household_id, o.exemption_year_id, o.bank_key, o.bank_name, o.amount_cents,
              ${USED_CENTS} AS used_cents, o.created_at
         FROM exemption_order o
        WHERE o.household_id = ANY($1::uuid[]) AND o.exemption_year_id = $2
          AND ($3::uuid IS NULL OR o.id = $3::uuid)
        ORDER BY o.created_at, o.id`,
      [this.householdIds, yearId, orderId ?? null],
    )) as OrderRow[];
    return rows.map(orderDto);
  }

  /** The name of every person: its own, or the current name of its account. */
  private async personNames(): Promise<Map<string, string>> {
    if (this.names === undefined) {
      const rows = (await this.manager.query(
        `SELECT p.id, coalesce(p.display_name, u.name, '') AS name
           FROM person p LEFT JOIN app_user u ON u.id = p.user_id
          WHERE p.household_id = ANY($1::uuid[])`,
        [this.householdIds],
      )) as { id: string; name: string }[];
      this.names = new Map(rows.map((row) => [row.id, row.name]));
    }
    return this.names;
  }
}
