import { TestBed } from '@angular/core/testing';
import { ErrorCode, type MeResponse } from '@fintrack/shared';
import {
  CASH_ID,
  GOAL_ID,
  NOW,
  SAVINGS_ID,
  accountInfo,
  bookingInfo,
  goalInfo,
  outdatedCash,
} from '../../../testing/accounts';
import {
  PRIVATE_ID,
  SHARED_ID,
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
import { CLOCK } from '../clock';
import { AccountsService } from './accounts.service';

const LIST = `/api/households/${PRIVATE_ID}/accounts`;
const SHARED_LIST = `/api/households/${SHARED_ID}/accounts`;

const member = (canEdit = false): MeResponse =>
  withHouseholds(me(), [privateSummary(), sharedSummary({ role: 'member', canEdit })], SHARED_ID);

describe('AccountsService', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [
        ...provideTestApp({ accounts: 'backend' }),
        { provide: CLOCK, useValue: () => NOW },
      ],
    }),
  );
  afterEach(() => http().verify());

  const service = () => TestBed.inject(AccountsService);

  /** Signs in and loads the list of the active household with `answer`. */
  async function loaded(user: MeResponse, answer: () => void): Promise<AccountsService> {
    await startSession({}, user);
    const loading = service().load();
    answer();
    await loading;
    return service();
  }

  describe('the list of the active household', () => {
    it('reads it and counts the accounts that need a check', async () => {
      const accounts = await loaded(me(), () =>
        http().expectOne(LIST).flush([accountInfo(), outdatedCash()]),
      );
      expect(accounts.list()?.map((a) => a.id)).toEqual([SAVINGS_ID, CASH_ID]);
      expect(accounts.toCheck()).toBe(1);
      expect(accounts.visible()).toBe(true);
    });

    it('asks once when the shell and the page load at the same time', async () => {
      await startSession({}, me());
      const both = [service().load(), service().load()];
      http().expectOne(LIST).flush([]);
      await Promise.all(both);
      expect(service().list()).toEqual([]);
    });

    it('keeps the last list when reading it again fails, and says what went wrong', async () => {
      const accounts = await loaded(me(), () => http().expectOne(LIST).flush([accountInfo()]));
      const again = accounts.load();
      failWith(LIST, 500, ErrorCode.INTERNAL_ERROR);
      await again;
      expect(accounts.list()).toHaveLength(1);
      expect(accounts.error()?.status).toBe(500);
    });

    it('ignores the answer for a household that is no longer active', async () => {
      await startSession({}, withHouseholds(me(), [privateSummary(), sharedSummary()]));
      const first = service().load();
      const session = TestBed.inject(SessionService);
      session.updatePreferences({ ...me().preferences, activeHouseholdId: SHARED_ID });
      expect(service().list()).toBeNull();
      const second = service().load();
      http()
        .expectOne(SHARED_LIST)
        .flush([accountInfo({ householdId: SHARED_ID })]);
      await second;
      http().expectOne(LIST).flush([accountInfo(), outdatedCash()]);
      await first;
      expect(service().list()).toHaveLength(1);
    });

    it('keeps nothing when the session ends', async () => {
      const accounts = await loaded(me(), () => http().expectOne(LIST).flush([outdatedCash()]));
      TestBed.inject(SessionService).endLocally();
      expect(accounts.list()).toBeNull();
      expect(accounts.toCheck()).toBe(0);
      expect(accounts.visible()).toBe(false);
    });
  });

  describe('permissions (ADR 0011)', () => {
    it('hides the accounts from a member once the API answers 404', async () => {
      const accounts = await loaded(member(), () =>
        failWith(SHARED_LIST, 404, ErrorCode.NOT_FOUND),
      );
      expect(accounts.hidden()).toBe(true);
      expect(accounts.visible()).toBe(false);
      expect(accounts.can('accounts.create')).toBe(false);
    });

    it('does not show them to a member before the API has answered', async () => {
      await startSession({}, member());
      expect(service().visible()).toBe(false);
    });

    it('shows them to an admin at once', async () => {
      await startSession({}, me());
      expect(service().visible()).toBe(true);
    });

    it('lets a member who can edit create accounts and set every balance', async () => {
      const foreign = accountInfo({ householdId: SHARED_ID, ownedByMe: false });
      const accounts = await loaded(member(true), () => http().expectOne(SHARED_LIST).flush([]));
      expect(accounts.can('accounts.create')).toBe(true);
      expect(accounts.can('balances.set', foreign)).toBe(true);
      expect(accounts.can('accounts.update', foreign)).toBe(false);
    });

    it('lets a member who can only view change nothing but the own accounts', async () => {
      const own = accountInfo({ householdId: SHARED_ID });
      const foreign = { ...own, ownedByMe: false };
      const accounts = await loaded(member(), () => http().expectOne(SHARED_LIST).flush([]));
      expect(accounts.can('accounts.create')).toBe(false);
      expect(accounts.can('balances.set', foreign)).toBe(false);
      expect(accounts.can('balances.set', own)).toBe(true);
      expect(accounts.can('accounts.update', own)).toBe(true);
    });

    it('reads the households again when an admin gets 404: the role or the household is gone', async () => {
      await startSession({}, withHouseholds(me(), [privateSummary(), sharedSummary()], SHARED_ID));
      const loading = service().load();
      failWith(SHARED_LIST, 404, ErrorCode.NOT_FOUND);
      await settle();
      http().expectOne('/api/auth/me').flush(member());
      await settle();
      http()
        .expectOne('/api/households')
        .flush([privateSummary(), sharedSummary({ role: 'member', canEdit: false })]);
      await loading;
      expect(service().visible()).toBe(false);
    });
  });

  describe('one account', () => {
    it('keeps an id from the address bar inside its path', async () => {
      await startSession({}, me());
      const account = service().get('../auth/me');
      http().expectOne('/api/accounts/..%2Fauth%2Fme').flush(accountInfo());
      await account;
    });

    it('reads the goals and the last five bookings of an account', async () => {
      await startSession({}, me());
      const goals = service().goals(SAVINGS_ID);
      http().expectOne(`/api/accounts/${SAVINGS_ID}/goals`).flush([goalInfo()]);
      expect((await goals)?.[0]?.id).toBe(GOAL_ID);
      const bookings = service().recentBookings(accountInfo());
      http()
        .expectOne(`/api/households/${PRIVATE_ID}/bookings?accountId=${SAVINGS_ID}&pageSize=5`)
        .flush({ items: [bookingInfo()], total: 1, page: 1, pageSize: 5 });
      expect(await bookings).toHaveLength(1);
    });

    it('answers null for goals and bookings the user cannot see (404)', async () => {
      await startSession({}, me());
      const goals = service().goals(SAVINGS_ID);
      failWith(`/api/accounts/${SAVINGS_ID}/goals`, 404, ErrorCode.NOT_FOUND);
      expect(await goals).toBeNull();
      const bookings = service().recentBookings(accountInfo());
      failWith(
        `/api/households/${PRIVATE_ID}/bookings?accountId=${SAVINGS_ID}&pageSize=5`,
        404,
        ErrorCode.NOT_FOUND,
      );
      expect(await bookings).toBeNull();
    });
  });

  describe('changes keep the list and the badge up to date', () => {
    const start = () =>
      loaded(me(), () => http().expectOne(LIST).flush([accountInfo(), outdatedCash()]));

    it('adds a new account at the end', async () => {
      const accounts = await start();
      const body = { id: 'new', name: 'Depot', type: 'depot' as const };
      const created = accounts.create(PRIVATE_ID, body);
      await answerCsrf();
      const post = http().expectOne({ method: 'POST', url: LIST });
      expect(post.request.body).toEqual(body);
      post.flush(accountInfo(body), { status: 201, statusText: 'Created' });
      await created;
      expect(accounts.list()?.map((a) => a.name)).toEqual([
        'Tagesgeld Urlaub',
        'Spardose',
        'Depot',
      ]);
    });

    it('replaces an account whose balance was set, so the badge goes', async () => {
      const accounts = await start();
      const saved = accounts.setBalance(CASH_ID, -500);
      await answerCsrf();
      const put = http().expectOne({ method: 'PUT', url: `/api/accounts/${CASH_ID}/balance` });
      expect(put.request.body).toEqual({ balanceCents: -500 });
      put.flush(outdatedCash({ balanceCents: -500, balanceUpdatedAt: NOW.toISOString() }));
      await saved;
      expect(accounts.list()?.[1]?.balanceCents).toBe(-500);
      expect(accounts.toCheck()).toBe(0);
    });

    it('edits, ignores and deletes an account', async () => {
      const accounts = await start();
      const edited = accounts.update(CASH_ID, { name: 'Sparschwein' });
      await answerCsrf();
      const patch = http().expectOne({ method: 'PATCH', url: `/api/accounts/${CASH_ID}` });
      expect(patch.request.body).toEqual({ name: 'Sparschwein' });
      patch.flush(outdatedCash({ name: 'Sparschwein' }));
      await edited;
      expect(accounts.list()?.[1]?.name).toBe('Sparschwein');

      const ignored = accounts.ignoreCheck(CASH_ID);
      await settle();
      http()
        .expectOne({ method: 'POST', url: `/api/accounts/${CASH_ID}/attention/ignore` })
        .flush(outdatedCash({ attentionIgnoredAt: NOW.toISOString() }));
      await ignored;
      expect(accounts.toCheck()).toBe(0);

      const removed = accounts.remove(CASH_ID);
      await settle();
      http()
        .expectOne({ method: 'DELETE', url: `/api/accounts/${CASH_ID}` })
        .flush(null, { status: 204, statusText: 'No Content' });
      await removed;
      expect(accounts.list()?.map((a) => a.id)).toEqual([SAVINGS_ID]);
    });

    it('reads the list again when it was changed while the answer was on its way', async () => {
      const accounts = await start();
      const loading = accounts.load();
      const stale = http().expectOne(LIST);
      const removed = accounts.remove(CASH_ID);
      await answerCsrf();
      http()
        .expectOne({ method: 'DELETE', url: `/api/accounts/${CASH_ID}` })
        .flush(null, { status: 204, statusText: 'No Content' });
      await removed;
      stale.flush([accountInfo(), outdatedCash()]);
      await settle();
      http().expectOne(LIST).flush([accountInfo()]);
      await loading;
      expect(accounts.list()?.map((a) => a.id)).toEqual([SAVINGS_ID]);
    });
  });
});
