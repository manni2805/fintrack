import { TestBed } from '@angular/core/testing';
import type { GoalEvent, GoalInfo, RateInfo, RateWriteResponse } from '@fintrack/shared';
import { GOAL_ID, goalInfo } from '../../../testing/accounts';
import { rateInfo } from '../../../testing/goals';
import {
  PRIVATE_ID,
  SHARED_ID,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import { answerCsrf, http, me, provideTestApp, startSession } from '../../../testing/test-app';
import { GoalsService } from '../goals/goals.service';
import { RatesService } from './rates.service';

const body = {
  id: 'r1',
  amountCents: 1_000,
  rhythm: { type: 'monthly' as const },
  startDate: '2026-12-15',
};
const open = goalInfo({ savedCents: 9_000, targetCents: 10_000 });

describe('RatesService', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({ providers: provideTestApp({ rates: 'backend' }) }),
  );
  afterEach(() => http().verify());

  const service = () => TestBed.inject(RatesService);

  async function loaded(goal: GoalInfo): Promise<void> {
    await startSession({}, me());
    const loading = TestBed.inject(GoalsService).load();
    http().expectOne(`/api/households/${PRIVATE_ID}/goals`).flush([goal]);
    await loading;
  }

  /** Answers the write at `url` with the goal as it is then. */
  async function answer(
    method: string,
    url: string,
    rate: Partial<RateInfo>,
    goal: GoalInfo,
    events: GoalEvent[] = [],
  ): Promise<unknown> {
    await answerCsrf();
    const request = http().expectOne({ method, url });
    request.flush({ rate: rateInfo(rate), goals: [goal], events } satisfies RateWriteResponse);
    return request.request.body as unknown;
  }

  it('lists the rates of the active household', async () => {
    await startSession({}, me());
    expect([service().visible(), service().list()]).toEqual([true, null]);
    const loading = service().load();
    http().expectOne(`/api/households/${PRIVATE_ID}/rates`).flush([rateInfo()]);
    await loading;
    expect(service().list()).toEqual([rateInfo()]);
  });

  it('does not ask for the rates without the right to see them', async () => {
    const summary = sharedSummary({ role: 'member', canEdit: true });
    await startSession({}, withHouseholds(me(), [summary], SHARED_ID, { shareRates: false }));
    await service().load();
    expect([service().visible(), service().list()]).toEqual([false, null]);
  });

  it('creates a rate, and the list of goals follows the answer', async () => {
    await loaded(open);
    const rates = { activeCount: 1, single: { amountCents: 1_000, rhythm: body.rhythm } };
    const created = service().create(open, body);
    const sent = await answer('POST', `/api/goals/${GOAL_ID}/rates`, body, { ...open, rates });
    expect(sent).toEqual(body);
    expect((await created).rate.id).toBe('r1');
    expect(TestBed.inject(GoalsService).list()?.[0]?.rates).toEqual(rates);
  });

  it('changes a rate, and the list of goals follows', async () => {
    await loaded(open);
    const rate = rateInfo();
    const updated = service().update(rate, { amountCents: 2_000 }, open);
    const sent = await answer('PATCH', `/api/rates/${rate.id}`, {}, { ...open, savedCents: 9_100 });
    expect(sent).toEqual({ amountCents: 2_000 });
    await updated;
    expect(TestBed.inject(GoalsService).list()?.[0]?.savedCents).toBe(9_100);
  });

  it('ends a rate, and the list of goals follows', async () => {
    await loaded(open);
    const rate = rateInfo();
    const ended = service().end(rate.id);
    const rates = { activeCount: 0, single: null };
    await answer('POST', `/api/rates/${rate.id}/end`, { status: 'ended' }, { ...open, rates });
    expect((await ended).rate.status).toBe('ended');
    expect(TestBed.inject(GoalsService).list()?.[0]?.rates).toEqual(rates);
  });

  // A repeated request books nothing again, so its answer has no events (ADR 0017).
  describe('works out what a repeated request does not say', () => {
    const types = ({ events }: RateWriteResponse) => events.map(({ type }) => type);

    it.each<[string, number, Partial<GoalInfo>, string[]]>([
      ['its deposit reached the goal', 1_000, { savedCents: 10_000 }, ['goalReached']],
      ['the goal is not reached', 999, { savedCents: 9_999 }, []],
      ['nothing was booked, others reached it', 0, { savedCents: 10_000 }, []],
      ['others deposited meanwhile', 1_000, { savedCents: 10_500 }, []],
    ])('%s', async (_, bookedCents, after, events) => {
      await loaded(open);
      const created = service().create(open, body);
      await answer('POST', `/api/goals/${GOAL_ID}/rates`, { bookedCents }, { ...open, ...after });
      expect(types(await created)).toEqual(events);
    });

    it('counts only what an edit has booked', async () => {
      await loaded(open);
      const updated = service().update(rateInfo({ bookedCents: 4_000 }), {}, open);
      const now = { ...open, savedCents: 10_000 };
      await answer('PATCH', `/api/rates/${rateInfo().id}`, { bookedCents: 5_000 }, now);
      expect(types(await updated)).toEqual(['goalReached']);
    });
  });

  describe('lets change the rates of a goal', () => {
    const rates = { activeCount: 0, single: null };
    const shared = (canEdit: boolean) =>
      withHouseholds(
        me(),
        [privateSummary(), sharedSummary({ role: 'member', canEdit })],
        SHARED_ID,
      );

    it.each<[string, boolean, GoalInfo['rates'], boolean]>([
      ['a member who can edit', true, rates, true],
      ['not one who may only view', false, rates, false],
      ['not one who cannot see the rates', true, null, false],
    ])('%s', async (_, canEdit, visible, allowed) => {
      await startSession({}, shared(canEdit));
      const goal = goalInfo({ householdId: SHARED_ID, rates: visible });
      expect(service().mayChange(goal)).toBe(allowed);
    });
  });
});
