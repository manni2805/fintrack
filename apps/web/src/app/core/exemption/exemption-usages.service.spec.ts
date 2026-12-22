import { TestBed } from '@angular/core/testing';
import { ErrorCode, type ExemptionUsageCreateRequest } from '@fintrack/shared';
import {
  orderInfo,
  orderUrl,
  usageInfo,
  usagePage,
  usageUrl,
  usagesUrl,
  withOrders,
  yearInfo,
  yearUrl,
} from '../../../testing/exemption';
import { answerRefresh } from '../../../testing/households';
import {
  answerCsrf,
  failWith,
  http,
  me,
  provideTestApp,
  settle,
  startSession,
} from '../../../testing/test-app';
import { ExemptionUsagesService } from './exemption-usages.service';
import { ExemptionService } from './exemption.service';

const ORDER = orderInfo();
const YEAR = withOrders(yearInfo(2026), [ORDER]);
const USAGE = usageInfo();

describe('ExemptionUsagesService', () => {
  let usages: ExemptionUsagesService;
  let changed: string[];
  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: provideTestApp() });
    await startSession({}, me());
    usages = TestBed.inject(ExemptionUsagesService);
    changed = [];
    usages.changed.subscribe((yearId) => changed.push(yearId));
  });
  afterEach(() => http().verify());

  /** The sums of the year are read again after a change. */
  const answerYear = async (usedCents: number) => {
    const year = withOrders(YEAR, [{ ...ORDER, usedCents }]);
    http().expectOne(yearUrl(YEAR.id)).flush(year);
    await settle();
  };
  const usedCents = () => TestBed.inject(ExemptionService).year(YEAR.id)?.usedCents;

  it('reads an order; an id from the address reaches no other path', async () => {
    const reading = usages.order(ORDER.id);
    http().expectOne(orderUrl(ORDER.id)).flush(ORDER);
    expect(await reading).toEqual(ORDER);
    void usages.order('../persons').catch(() => undefined);
    failWith('/api/exemption-orders/..%2Fpersons', 404, ErrorCode.NOT_FOUND);
    await answerRefresh(me());
  });

  it('reads one page of a year, with every value of a filter, and the sum of all pages', async () => {
    const filter = { orderId: ['o1', 'o2'], month: ['2026-03', '2026-06'] };
    const reading = usages.list(YEAR.id, filter, { page: 2, pageSize: 10 });
    const page = usagePage([USAGE], { total: 11, page: 2, sumCents: 54_180 });
    http()
      .expectOne(
        `${usagesUrl(YEAR.id)}?orderId=o1&orderId=o2&month=2026-03&month=2026-06&page=2&pageSize=10`,
      )
      .flush(page);
    expect(await reading).toEqual(page);
  });

  it('reads the first entries, with the sum of the API', async () => {
    const reading = usages.first(YEAR.id, {}, 20);
    http()
      .expectOne(`${usagesUrl(YEAR.id)}?page=1&pageSize=20`)
      .flush(usagePage([USAGE], { total: 30, sumCents: 99_000 }));
    expect(await reading).toMatchObject({ items: [USAGE], total: 30, sumCents: 99_000 });
  });

  it('reads one usage', async () => {
    const reading = usages.get(USAGE.id);
    http().expectOne(usageUrl(USAGE.id)).flush(USAGE);
    expect(await reading).toEqual(USAGE);
  });

  it('adds a usage and reads the sums again', async () => {
    const body: ExemptionUsageCreateRequest = {
      id: USAGE.id,
      amountCents: USAGE.amountCents,
      usageDate: USAGE.usageDate,
      note: null,
    };
    const adding = usages.add(ORDER, body);
    await answerCsrf();
    const request = http().expectOne({ method: 'POST', url: `${orderUrl(ORDER.id)}/usages` });
    expect(request.request.body).toEqual(body);
    request.flush(USAGE, { status: 201, statusText: 'Created' });
    await settle();
    expect(changed).toEqual([YEAR.id]);
    await answerYear(USAGE.amountCents);
    expect(await adding).toEqual(USAGE);
    expect(usedCents()).toBe(USAGE.amountCents);
  });

  it('changes only what it is given', async () => {
    const changing = usages.update(ORDER, USAGE.id, { amountCents: 100 });
    await answerCsrf();
    const request = http().expectOne({ method: 'PATCH', url: usageUrl(USAGE.id) });
    expect(request.request.body).toEqual({ amountCents: 100 });
    request.flush({ ...USAGE, amountCents: 100 });
    await settle();
    await answerYear(100);
    expect(await changing).toMatchObject({ amountCents: 100 });
    expect(changed).toEqual([YEAR.id]);
  });

  it('deletes a usage and brings it back', async () => {
    const deleting = usages.remove(ORDER, USAGE.id);
    await answerCsrf();
    http()
      .expectOne({ method: 'DELETE', url: usageUrl(USAGE.id) })
      .flush(null);
    await settle();
    await answerYear(0);
    await deleting;

    const restoring = usages.restore(ORDER, USAGE.id);
    await settle();
    http()
      .expectOne({ method: 'POST', url: `${usageUrl(USAGE.id)}/restore` })
      .flush(USAGE);
    await settle();
    await answerYear(USAGE.amountCents);
    expect(await restoring).toEqual(USAGE);
    expect(changed).toEqual([YEAR.id, YEAR.id]);
    expect(usedCents()).toBe(USAGE.amountCents);
  });

  it('says nothing about a refused change', async () => {
    const deleting = usages.remove(ORDER, USAGE.id).catch(() => 'refused');
    await answerCsrf();
    failWith({ method: 'DELETE', url: usageUrl(USAGE.id) }, 404, ErrorCode.NOT_FOUND);
    await answerRefresh(me());
    expect(await deleting).toBe('refused');
    expect(changed).toEqual([]);
  });

  it('reads a year and its usages again when a change may have been stored', async () => {
    const reading = usages.refresh(YEAR.id);
    expect(changed).toEqual([YEAR.id]);
    await answerYear(500);
    await reading;
    expect(usedCents()).toBe(500);
  });
});
