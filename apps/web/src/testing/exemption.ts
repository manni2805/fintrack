// Tax exemption fixtures for specs, as the API returns them. Used by specs only.
import type {
  ExemptionAllowanceInfo,
  ExemptionHolderInfo,
  ExemptionOrderInfo,
  ExemptionUsageInfo,
  ExemptionUsagePage,
  ExemptionYearDetail,
  ExemptionYearInfo,
  PersonInfo,
} from '@fintrack/shared';
import { OTHER_ID, PRIVATE_ID, SHARED_ID } from './households';

/** "Now" of the exemption specs; give it to `CLOCK`. The next tax year cannot be chosen yet. */
export const NOW = new Date('2026-06-15T10:00:00.000Z');
/** From October on the next tax year can be chosen as well. */
export const AUTUMN = new Date('2026-11-15T10:00:00.000Z');

export const PERSONS_URL = `/api/households/${PRIVATE_ID}/persons`;
export const YEARS_URL = `/api/households/${PRIVATE_ID}/exemption-years`;
export const SHARED_YEARS_URL = `/api/households/${SHARED_ID}/exemption-years`;
export const ALLOWANCES_URL = '/api/exemption-allowances';
export const yearUrl = (id: string) => `/api/exemption-years/${id}`;

/** The user's own person. */
export const alex: PersonInfo = {
  id: '0193c000-0000-7000-8000-00000000000a',
  householdId: PRIVATE_ID,
  name: 'Alex',
  hasAccount: true,
  createdAt: '2026-01-01T08:00:00.000Z',
};
export const sam: PersonInfo = {
  ...alex,
  id: '0193c000-0000-7000-8000-00000000000b',
  name: 'Sam',
  hasAccount: false,
};
export const mia: PersonInfo = {
  ...sam,
  id: '0193c000-0000-7000-8000-00000000000c',
  name: 'Mia',
};

export const holderOf = (...persons: PersonInfo[]): ExemptionHolderInfo => ({
  id: `holder-${persons.map(({ name }) => name.toLowerCase()).join('-')}`,
  householdId: PRIVATE_ID,
  assessment: persons.length === 2 ? 'joint' : 'single',
  persons: persons.map(({ id, name }) => ({ id, name })),
});

/** A year of `persons` without orders. */
export function yearInfo(
  taxYear: number,
  persons: PersonInfo[] = [alex],
  overrides: Partial<ExemptionYearInfo> = {},
): ExemptionYearInfo {
  const holder = holderOf(...persons);
  return {
    id: `${holder.id}-${taxYear}`,
    householdId: PRIVATE_ID,
    taxYear,
    holder,
    allowanceCents: persons.length === 2 ? 200_000 : 100_000,
    distributedCents: 0,
    usedCents: 0,
    orderCount: 0,
    rolledOver: false,
    createdAt: `${taxYear}-01-02T08:00:00.000Z`,
    ...overrides,
  };
}

export const orderInfo = (overrides: Partial<ExemptionOrderInfo> = {}): ExemptionOrderInfo => ({
  id: `order-${overrides.bankKey ?? overrides.bankName ?? 'ing'}`,
  householdId: PRIVATE_ID,
  exemptionYearId: 'holder-alex-2026',
  bankKey: overrides.bankName ? null : 'ing',
  bankName: null,
  amountCents: 50_000,
  usedCents: 0,
  createdAt: '2026-01-02T09:00:00.000Z',
  ...overrides,
});

/** `year` with its orders, and the sums the API works out from them. */
export function withOrders(
  year: ExemptionYearInfo,
  orders: ExemptionOrderInfo[],
): ExemptionYearDetail {
  const sum = (key: 'amountCents' | 'usedCents') =>
    orders.reduce((total, order) => total + order[key], 0);
  return {
    ...year,
    distributedCents: sum('amountCents'),
    usedCents: sum('usedCents'),
    orderCount: orders.length,
    orders,
  };
}

/** `year` as a member of a shared household reads it, kept by `name` in a household of their own. */
export function sharedBy(name: string, year: ExemptionYearDetail): ExemptionYearDetail {
  const householdId = OTHER_ID;
  return {
    ...year,
    householdId,
    holder: { ...year.holder, householdId, sharedByName: name },
    orders: year.orders.map((order) => ({ ...order, householdId })),
  };
}

/** What the list of years says about a year: everything but its orders. */
export function summaryOf(year: ExemptionYearDetail): ExemptionYearInfo {
  const summary: Partial<ExemptionYearDetail> = { ...year };
  delete summary.orders;
  return summary as ExemptionYearInfo;
}

export const ALLOWANCES: ExemptionAllowanceInfo[] = [
  { taxYear: 2009, singleCents: 80_100, jointCents: 160_200 },
  { taxYear: 2023, singleCents: 100_000, jointCents: 200_000 },
];

export const orderUrl = (id: string) => `/api/exemption-orders/${id}`;
export const usagesUrl = (yearId: string) => `${yearUrl(yearId)}/usages`;
export const usageUrl = (id: string) => `/api/exemption-usages/${id}`;

/** A usage of the order of `orderInfo()`. */
export const usageInfo = (overrides: Partial<ExemptionUsageInfo> = {}): ExemptionUsageInfo => ({
  id: '0193c000-0000-7000-8000-0000000000e1',
  householdId: PRIVATE_ID,
  orderId: 'order-ing',
  amountCents: 9_640,
  usageDate: '2026-03-31',
  note: 'Interest Q1',
  accountId: null,
  createdAt: '2026-04-01T08:00:00.000Z',
  ...overrides,
});

/** The answer of the API with `items`, if not told otherwise everything there is. */
export const usagePage = (
  items: ExemptionUsageInfo[],
  overrides: Partial<ExemptionUsagePage> = {},
): ExemptionUsagePage => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 10,
  sumCents: items.reduce((sum, { amountCents }) => sum + amountCents, 0),
  ...overrides,
});
