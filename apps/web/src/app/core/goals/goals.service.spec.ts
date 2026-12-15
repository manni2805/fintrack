import { TestBed } from '@angular/core/testing';
import { ErrorCode, type GoalInfo, type HouseholdSharing, type MeResponse } from '@fintrack/shared';
import { GOAL_ID, SAVINGS_ID, bookingInfo, goalInfo } from '../../../testing/accounts';
import { cycleInfo, rateInfo } from '../../../testing/goals';
import {
  PRIVATE_ID,
  SHARED_ID,
  answerRefresh,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import {
  answerCsrf,
  failWith,
  http,
  me,
  provideTestApp,
  settle,
  startSession,
} from '../../../testing/test-app';
import { SessionService } from '../auth/session.service';
import { GoalsService } from './goals.service';

const LIST = `/api/households/${PRIVATE_ID}/goals`;
const SHARED_LIST = `/api/households/${SHARED_ID}/goals`;

const memberList = [privateSummary(), sharedSummary({ role: 'member', canEdit: false })];
const member = (canEdit = false, sharing: Partial<HouseholdSharing> = {}): MeResponse =>
  withHouseholds(
    me(),
    [privateSummary(), sharedSummary({ role: 'member', canEdit })],
    SHARED_ID,
    sharing,
  );

describe('GoalsService', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp() }));
  afterEach(() => http().verify());

  const service = () => TestBed.inject(GoalsService);
  const names = () =>
    service()
      .list()
      ?.map(({ name }) => name);

  /** Signs in and loads the list of the active household. */
  async function loaded(goals: GoalInfo[], user: MeResponse = me(), url = LIST) {
    await startSession({}, user);
    const loading = service().load();
    http().expectOne(url).flush(goals);
    await loading;
    return service();
  }

  it('reads the goals of the active household', async () => {
    const goals = await loaded([goalInfo()]);
    expect(goals.list()?.map(({ id }) => id)).toEqual([GOAL_ID]);
    expect(goals.visible()).toBe(true);
    expect(goals.error()).toBeNull();
  });

  it('shows nothing of the old household after a switch', async () => {
    const user = withHouseholds(me(), [privateSummary(), sharedSummary()]);
    const goals = await loaded([goalInfo()], user);
    TestBed.inject(SessionService).updatePreferences({
      ...me().preferences,
      activeHouseholdId: SHARED_ID,
    });
    expect(goals.list()).toBeNull();
  });

  describe('permissions (ADR 0011)', () => {
    it.each<[string, MeResponse, { visible: boolean; create: boolean; change: boolean }]>([
      ['an admin', me(), { visible: true, create: true, change: true }],
      ['a member who may edit', member(true), { visible: true, create: true, change: true }],
      [
        // A goal needs an account.
        'a member who may edit but cannot see the accounts',
        member(true, { shareBalances: false }),
        { visible: true, create: false, change: true },
      ],
      ['a member who may only view', member(), { visible: true, create: false, change: false }],
      [
        'a member without the goals',
        member(true, { shareGoals: false }),
        { visible: false, create: false, change: true },
      ],
    ])('%s', async (_, user, expected) => {
      await startSession({}, user);
      const goal = goalInfo({ householdId: user.activeHouseholdId ?? '' });
      expect({
        visible: service().visible(),
        create: service().mayCreate(),
        // Who was given a goal can see it, so only the role counts.
        change: service().mayChange(goal),
      }).toEqual(expected);
    });

    it('does not ask for goals the user cannot see', async () => {
      await startSession({}, member(false, { shareGoals: false }));
      await service().load();
      expect(service().error()?.status).toBe(404);
      http().expectNone(SHARED_LIST);
    });

    it('hides them when a switch was changed meanwhile (404), and reads the rights again', async () => {
      await startSession({}, member());
      const loading = service().load();
      failWith(SHARED_LIST, 404, ErrorCode.NOT_FOUND);
      await loading;
      expect(service().visible()).toBe(false);
      await answerRefresh(member(false, { shareGoals: false }), memberList);
    });
  });

  describe('changes keep the list up to date, in the order of the API', () => {
    const holiday = goalInfo({ id: 'a', name: 'Urlaub', dueDate: '2027-06-01' });
    const reserve = goalInfo({ id: 'b', name: 'Notgroschen' });

    it('puts a new goal where its due date belongs', async () => {
      const goals = await loaded([holiday, reserve]);
      const body = {
        id: 'c',
        name: 'Auto',
        icon: 'car' as const,
        accountId: SAVINGS_ID,
        targetCents: 100,
        dueDate: '2027-01-01',
      };
      const created = goals.create(PRIVATE_ID, body);
      await answerCsrf();
      const post = http().expectOne({ method: 'POST', url: LIST });
      expect(post.request.body).toEqual(body);
      post.flush(goalInfo(body), { status: 201, statusText: 'Created' });
      await created;
      expect(names()).toEqual(['Auto', 'Urlaub', 'Notgroschen']);
    });

    it('moves a renamed goal: without a date last, then by name without regard to case', async () => {
      const goals = await loaded([holiday, reserve, goalInfo({ id: 'c', name: 'Umzug' })]);
      const saved = goals.update('c', { name: 'altes Auto' });
      await answerCsrf();
      const patch = http().expectOne({ method: 'PATCH', url: '/api/goals/c' });
      expect(patch.request.body).toEqual({ name: 'altes Auto' });
      patch.flush(goalInfo({ id: 'c', name: 'altes Auto' }));
      await saved;
      expect(names()).toEqual(['Urlaub', 'altes Auto', 'Notgroschen']);
    });

    it('takes a deleted goal out', async () => {
      const goals = await loaded([holiday, reserve]);
      const removed = goals.remove('a');
      await answerCsrf();
      http()
        .expectOne({ method: 'DELETE', url: '/api/goals/a' })
        .flush(null, { status: 204, statusText: 'No Content' });
      await removed;
      expect(names()).toEqual(['Notgroschen']);
    });
  });

  describe('one goal', () => {
    it('keeps an id from the address bar inside its path', async () => {
      await startSession({}, me());
      const goal = service().get('../auth/me');
      http().expectOne('/api/goals/..%2Fauth%2Fme').flush(goalInfo());
      await goal;
    });

    it('reads the last five bookings of the current cycle', async () => {
      await startSession({}, me());
      const bookings = service().recentBookings(goalInfo({ cycleNo: 2 }));
      http()
        .expectOne(`/api/households/${PRIVATE_ID}/bookings?goalId=${GOAL_ID}&cycleNo=2&pageSize=5`)
        .flush({ items: [bookingInfo()], total: 1, page: 1, pageSize: 5 });
      expect(await bookings).toHaveLength(1);
    });

    it('reads the previous cycles, and asks for none in the first cycle', async () => {
      await startSession({}, me());
      expect(await service().cycles(goalInfo())).toEqual([]);
      const cycles = service().cycles(goalInfo({ cycleNo: 2 }));
      http().expectOne(`/api/goals/${GOAL_ID}/cycles`).flush([cycleInfo()]);
      expect(await cycles).toEqual([cycleInfo()]);
    });

    it('reads the savings rates', async () => {
      await startSession({}, me());
      const rates = service().rates(goalInfo());
      http().expectOne(`/api/goals/${GOAL_ID}/rates`).flush([rateInfo()]);
      expect(await rates).toEqual([rateInfo()]);
    });

    it('has no savings rates for a member who cannot see them, without a request', async () => {
      await startSession({}, member(true, { shareRates: false }));
      expect(await service().rates(goalInfo({ householdId: SHARED_ID }))).toEqual([]);
    });

    it('has none either when they were hidden meanwhile (404)', async () => {
      await startSession({}, member());
      const rates = service().rates(goalInfo({ householdId: SHARED_ID }));
      failWith(`/api/goals/${GOAL_ID}/rates`, 404, ErrorCode.NOT_FOUND);
      expect(await rates).toEqual([]);
      await settle();
      await answerRefresh(member(false, { shareRates: false }), memberList);
    });
  });
});
