import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import type { MeResponse } from '@fintrack/shared';
import {
  NOW,
  accountInfo,
  answerAccountParts,
  bookingInfo,
  goalInfo,
  openAccount,
} from '../../../testing/accounts';
import { answerBooking, openBooking } from '../../../testing/bookings';
import { answerGoalParts, openGoal } from '../../../testing/goals';
import { SHARED_ID, sharedSummary, withHouseholds } from '../../../testing/households';
import { notificationInfo, notificationList } from '../../../testing/notifications';
import { http, me, provideTestApp, settle } from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { CLOCK } from '../../core/clock';

/** The bell in the headers of the pages that got it after S01, S02, S06 and S08. */
describe('Notification bell of the pages', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [
        ...provideTestApp({ routes, notifications: notificationList([notificationInfo()]) }),
        { provide: CLOCK, useValue: () => NOW },
      ],
    }),
  );
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
  });

  const group = (root: ParentNode) =>
    root.querySelector<HTMLElement>('ft-page-header pn-icon-group');
  const bell = (root: ParentNode) =>
    group(root)?.querySelector<HTMLButtonElement>('ft-notification-bell button');
  /** The names of the icons in the header, all without a surface of their own. */
  const icons = (root: ParentNode) => {
    const buttons = [...(group(root)?.querySelectorAll('button') ?? [])];
    expect(buttons.every((button) => button.matches('.pn-icbtn-plain'))).toBe(true);
    return buttons.map((button) => button.getAttribute('aria-label'));
  };
  const label = (root: ParentNode) =>
    group(root)?.querySelector('[role="group"]')?.getAttribute('aria-label') ??
    group(root)?.getAttribute('aria-label');

  const BELL = 'Notifications, 1 unread';
  const viewer = withHouseholds(
    me({}, 'en'),
    [sharedSummary({ role: 'member', canEdit: false })],
    SHARED_ID,
  );
  const shared = { householdId: SHARED_ID };

  describe.each([
    {
      page: 'S03',
      name: 'Savings goal',
      open: (user?: MeResponse) => openGoal(goalInfo(user && shared), {}, user),
      answer: async () => {
        http().expectOne(`/api/goals/${goalInfo().id}`).flush(goalInfo());
        await settle();
        answerGoalParts(goalInfo());
      },
    },
    {
      page: 'S05',
      name: 'Transaction',
      open: (user?: MeResponse) => openBooking(bookingInfo(user && shared), {}, user),
      answer: () => answerBooking(bookingInfo()),
    },
    {
      page: 'S07',
      name: 'Account',
      open: (user?: MeResponse) =>
        openAccount(accountInfo(user && { ...shared, ownedByMe: false }), { user }),
      answer: async () => {
        http().expectOne(`/api/accounts/${accountInfo().id}`).flush(accountInfo());
        await settle();
        answerAccountParts(accountInfo());
      },
    },
  ])('$page', ({ name, open, answer }) => {
    it('has the bell before “More actions”', async () => {
      const { root } = await open();
      expect(icons(root)).toEqual([BELL, 'More actions']);
      expect(label(root)).toBe(name);
    });

    it('has the bell alone for a member who may only view', async () => {
      const { root } = await open(viewer);
      expect(icons(root)).toEqual([BELL]);
    });

    it('is where Back on S18 leads, with the focus on the bell', async () => {
      const { root, refresh } = await open();
      const { url } = TestBed.inject(Router);
      bell(root)?.focus();
      bell(root)?.click();
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/notifications');
      root.querySelector<HTMLButtonElement>('ft-page-header button[aria-label="Back"]')?.click();
      await refresh();
      await answer();
      await refresh();
      expect(TestBed.inject(Router).url).toBe(url);
      expect(bell(root)).not.toBeUndefined();
      expect(document.activeElement).toBe(bell(root));
    });
  });
});
