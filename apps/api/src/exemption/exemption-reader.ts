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
  person_name: string;
  partner_person_id: string | null;
  partner_name: string | null;
  manager_name: string | null;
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

/**
 * How a household sees exemption data (ADR 0011): `owned` is its own data, for the managing user;
 * `shared` is the data of the holders shared into it, for its members.
 */
export type ExemptionView = 'owned' | 'shared';

/**
 * The holders shared into the shared household `$1` while its switch is on. That the user is a
 * member of it is checked by the caller, in the same snapshot.
 */
const SHARED_HOLDERS = `(SELECT s.holder_id FROM exemption_share s
                           JOIN household b ON b.id = s.household_id
                          WHERE s.household_id = $1 AND NOT b.is_private AND b.share_exemption)`;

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

/**
 * Reads the exemption data that one household sees for the responses (S09). Every query is scoped
 * by the household and its view; the caller has checked the access.
 */
export class ExemptionReader {
  constructor(
    private readonly manager: EntityManager,
    private readonly householdId: string,
    private readonly view: ExemptionView = 'owned',
  ) {}

  /**
   * The holders, oldest first, with the names of their persons: a person's own name, or the current
   * name of its account. In the shared view also with the name of the managing user, the one member
   * of the owning household.
   */
  async holders(): Promise<ExemptionHolderDto[]> {
    const scope = this.view === 'owned' ? 'h.household_id = $1' : `h.id IN ${SHARED_HOLDERS}`;
    const rows = (await this.manager.query(
      `SELECT h.id, h.household_id, h.person_id, coalesce(p.display_name, pu.name, '') AS person_name,
              h.partner_person_id, coalesce(q.display_name, qu.name, '') AS partner_name,
              (SELECT u.name FROM household_member m JOIN app_user u ON u.id = m.user_id
                WHERE m.household_id = h.household_id ORDER BY m.joined_at LIMIT 1) AS manager_name
         FROM exemption_holder h
         JOIN person p ON p.household_id = h.household_id AND p.id = h.person_id
         LEFT JOIN app_user pu ON pu.id = p.user_id
         LEFT JOIN person q ON q.household_id = h.household_id AND q.id = h.partner_person_id
         LEFT JOIN app_user qu ON qu.id = q.user_id
        WHERE ${scope}
        ORDER BY h.created_at, h.id`,
      [this.householdId],
    )) as HolderRow[];
    return rows.map((row) => {
      const persons = [{ id: row.person_id, name: row.person_name }];
      if (row.partner_person_id !== null) {
        persons.push({ id: row.partner_person_id, name: row.partner_name ?? '' });
      }
      return {
        id: row.id,
        householdId: row.household_id,
        assessment: row.partner_person_id === null ? 'single' : 'joint',
        persons,
        ...(this.view === 'shared' && { sharedByName: row.manager_name ?? '' }),
      };
    });
  }

  /** The years with their holder, allowance and sums: of one tax year, or one year by id. */
  async years(filter: { taxYear?: number; id?: string } = {}): Promise<ExemptionYearDto[]> {
    const scope =
      this.view === 'owned' ? 'y.household_id = $1' : `y.holder_id IN ${SHARED_HOLDERS}`;
    const rows = (await this.manager.query(
      `SELECT y.id, y.household_id, y.holder_id, y.tax_year, y.rolled_over, y.created_at,
              coalesce(sum(o.amount_cents), 0) AS distributed_cents,
              coalesce(sum(${USED_CENTS}), 0) AS used_cents,
              count(o.id)::int AS order_count
         FROM exemption_year y
         LEFT JOIN exemption_order o
           ON o.household_id = y.household_id AND o.exemption_year_id = y.id
        WHERE ${scope}
          AND ($2::int IS NULL OR y.tax_year = $2::int)
          AND ($3::uuid IS NULL OR y.id = $3::uuid)
        GROUP BY y.id
        ORDER BY y.tax_year, y.created_at, y.id`,
      [this.householdId, filter.taxYear ?? null, filter.id ?? null],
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
        WHERE o.household_id = $1 AND o.exemption_year_id = $2
          AND ($3::uuid IS NULL OR o.id = $3::uuid)
        ORDER BY o.created_at, o.id`,
      [this.householdId, yearId, orderId ?? null],
    )) as OrderRow[];
    return rows.map(orderDto);
  }
}
