import { Location } from '@angular/common';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ErrorCode, type MeResponse } from '@fintrack/shared';
import { PnToast } from '@manni2805/pane/toast';
import { adminMe } from '../../../testing/admin';
import {
  PRIVATE_ID,
  SHARED_ID,
  answerSwitch,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import {
  ACCOUNT_ID,
  GOAL_ID,
  NOTIFICATION_ID,
  notificationInfo,
} from '../../../testing/notifications';
import {
  answerCsrf,
  failWith,
  http,
  me,
  provideTestApp,
  settle,
  startSession,
} from '../../../testing/test-app';
import { Connectivity } from '../../core/network/connectivity';
import { ExemptionLink } from '../exemption/exemption-link';
import { NotificationLink } from './notification-link';

@Component({ template: '' })
class Blank {}

const PATCH = { method: 'PATCH', url: `/api/notifications/${NOTIFICATION_ID}` };
const both = [privateSummary(), sharedSummary()];
const inPrivate = (): MeResponse => withHouseholds(me(), both, PRIVATE_ID);
const inShared = (): MeResponse => withHouseholds(me(), both, SHARED_ID);

describe('NotificationLink', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: provideTestApp({
        routes: [
          { path: 'notifications', component: Blank },
          { path: 'goals/:id', component: Blank },
          { path: 'accounts/:id', component: Blank },
          { path: 'exemption/orders/:id', component: Blank },
          { path: 'household', component: Blank },
          { path: 'profile', component: Blank },
          { path: 'admin', component: Blank },
        ],
      }),
    }),
  );
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
  });

  const link = () => TestBed.inject(NotificationLink);
  const router = () => TestBed.inject(Router);
  const state = () => TestBed.inject(Location).getState() as Record<string, unknown> | null;
  const toast = () => vi.spyOn(TestBed.inject(PnToast), 'show');
  const onS18 = async (user: MeResponse = inPrivate()) => {
    await startSession({}, user);
    await router().navigateByUrl('/notifications');
  };
  /** Answers the PATCH that marks the notification as read. */
  const answerRead = async () => {
    await answerCsrf();
    http()
      .expectOne(PATCH)
      .flush(notificationInfo({ readAt: '2026-12-18T09:00:00.000Z' }));
    await settle();
  };

  it('marks it as read and opens its goal (S03), whose Back leads to S18', async () => {
    await onS18();
    const opening = link().open(notificationInfo());
    await answerRead();
    await opening;
    expect(router().url).toBe(`/goals/${GOAL_ID}`);
    expect(state()).toMatchObject({ fromPage: true });
  });

  it('opens an account (S07), whose Back leads to S18', async () => {
    await onS18();
    const opening = link().open(notificationInfo({ target: { accountId: ACCOUNT_ID } }));
    await answerRead();
    await opening;
    expect(router().url).toBe(`/accounts/${ACCOUNT_ID}`);
    expect(state()).toMatchObject({ fromPage: true });
  });

  describe('of a tax exemption order (S10)', () => {
    const notification = notificationInfo({
      kind: 'exemption80',
      params: { taxYear: 2026, bankKey: 'ing', personNames: ['Mia'], percent: 82 },
      target: { orderId: 'order-1' },
    });

    it('opens the order, whose Back leads to S18', async () => {
      await onS18();
      router().setUpLocationChangeListener();
      const opening = link().open(notification);
      await answerRead();
      await opening;
      expect(router().url).toBe('/exemption/orders/order-1');
      await TestBed.inject(ExemptionLink).leave('/exemption');
      expect(router().url).toBe('/notifications');
    });

    it('switches to the private household first when another one is active', async () => {
      await onS18(inShared());
      const opening = link().open(notification);
      await answerRead();
      await answerSwitch(inPrivate());
      await opening;
      expect(router().url).toBe('/exemption/orders/order-1');
    });
  });

  describe('of the administration', () => {
    const about = (event: string) =>
      notificationInfo({
        householdId: null,
        kind: 'admin',
        params: { event: event as never },
        target: {},
      });

    it.each(['passwordLinkCreated', 'secondFactorReset'])(
      'opens the profile (S15) for %s, and keeps the household',
      async (event) => {
        await onS18(inShared());
        const opening = link().open(about(event));
        await answerRead();
        await opening;
        expect(router().url).toBe('/profile');
      },
    );

    it('opens the profile offline without marking it as read', async () => {
      await onS18();
      TestBed.inject(Connectivity).lost();
      await link().open(about('secondFactorReset'));
      expect(router().url).toBe('/profile');
      http().expectNone(PATCH);
    });

    it.each(['roleLost', 'somethingNew'])('marks %s as read, and stays', async (event) => {
      await onS18();
      const opening = link().open(about(event));
      await answerRead();
      await opening;
      expect(router().url).toBe('/notifications');
    });

    describe('roleReceived', () => {
      const ME = '/api/auth/me';

      it('opens the administration (S30)', async () => {
        await onS18(adminMe());
        const opening = link().open(about('roleReceived'));
        await answerRead();
        await opening;
        expect(router().url).toBe('/admin');
        http().expectNone(ME);
      });

      it('reads the user first if the app does not know of the role yet', async () => {
        await onS18();
        const opening = link().open(about('roleReceived'));
        await answerRead();
        expect(router().url).toBe('/notifications');
        http().expectOne(ME).flush(adminMe());
        await opening;
        expect(router().url).toBe('/admin');
      });

      it('stays and says why if the user cannot be read', async () => {
        await onS18();
        const shown = toast();
        const opening = link().open(about('roleReceived'));
        await answerRead();
        failWith(ME, 500, ErrorCode.INTERNAL_ERROR);
        await opening;
        expect(router().url).toBe('/notifications');
        expect(shown).toHaveBeenCalledWith(expect.any(String), { tone: 'danger' });
      });

      it('is not available offline while the app does not know of the role', async () => {
        await onS18();
        const shown = toast();
        TestBed.inject(Connectivity).lost();
        await link().open(about('roleReceived'));
        expect(router().url).toBe('/notifications');
        expect(shown).toHaveBeenCalledWith('Not available offline', { tone: 'warning' });
        http().expectNone(ME);
      });
    });
  });

  it('opens the household (S13) without a target', async () => {
    await onS18();
    const opening = link().open(notificationInfo({ target: {} }));
    await answerRead();
    await opening;
    expect(router().url).toBe('/household');
  });

  it('opens the household (S13) for an activity of a member', async () => {
    await onS18();
    const opening = link().open(
      notificationInfo({
        kind: 'householdActivity',
        params: { change: 'joined', memberName: 'Mia' },
        target: { memberId: '0193c000-0000-7000-8000-0000000000c1' },
      }),
    );
    await answerRead();
    await opening;
    expect(router().url).toBe('/household');
  });

  it('asks the API for one that was read already, which says whether it is still there', async () => {
    await onS18();
    const opening = link().open(notificationInfo({ readAt: '2026-12-18T08:00:00.000Z' }));
    await answerRead();
    await opening;
    expect(router().url).toBe(`/goals/${GOAL_ID}`);
  });

  it('says that one is gone (404) and stays on S18', async () => {
    await onS18();
    const shown = toast();
    const opening = link().open(notificationInfo());
    await answerCsrf();
    failWith(PATCH, 404, ErrorCode.NOT_FOUND);
    await opening;
    expect(router().url).toBe('/notifications');
    expect(shown).toHaveBeenCalledWith('This notification is no longer available.', {
      tone: 'warning',
    });
  });

  it('opens the target when marking it as read failed otherwise', async () => {
    await onS18();
    const opening = link().open(notificationInfo());
    await answerCsrf();
    failWith(PATCH, 500, ErrorCode.INTERNAL_ERROR);
    await opening;
    expect(router().url).toBe(`/goals/${GOAL_ID}`);
  });

  it('switches to the household of the target first', async () => {
    await onS18();
    const opening = link().open(notificationInfo({ householdId: SHARED_ID }));
    await answerRead();
    await answerSwitch(inShared());
    await opening;
    expect(router().url).toBe(`/goals/${GOAL_ID}`);
  });

  it('stays on S18 when the switch fails, which says why', async () => {
    await onS18();
    const shown = toast();
    const opening = link().open(notificationInfo({ householdId: SHARED_ID }));
    await answerRead();
    failWith({ method: 'PATCH', url: '/api/me/preferences' }, 500, ErrorCode.INTERNAL_ERROR);
    await opening;
    expect(router().url).toBe('/notifications');
    expect(shown).toHaveBeenCalledWith(expect.any(String), { tone: 'danger' });
  });

  describe('offline', () => {
    beforeEach(() => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false));

    it('opens a target in the active household without marking it as read', async () => {
      await onS18();
      await link().open(notificationInfo());
      expect(router().url).toBe(`/goals/${GOAL_ID}`);
      http().expectNone(PATCH);
    });

    it('does not switch the household: the target is not available offline', async () => {
      await onS18();
      const shown = toast();
      await link().open(notificationInfo({ householdId: SHARED_ID }));
      expect(router().url).toBe('/notifications');
      expect(shown).toHaveBeenCalledWith('Not available offline', { tone: 'warning' });
    });
  });

  it('opens once when tapped twice', async () => {
    await onS18();
    const first = link().open(notificationInfo());
    const second = link().open(notificationInfo());
    await answerRead();
    await Promise.all([first, second]);
    expect(router().url).toBe(`/goals/${GOAL_ID}`);
  });
});
