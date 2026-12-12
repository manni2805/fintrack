import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ErrorCode, type HouseholdInvitationInfo } from '@fintrack/shared';
import {
  OTHER_ID,
  PRIVATE_ID,
  SHARED_ID,
  answerHousehold,
  detailOf,
  invitationInfo,
  memberInfo,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import {
  LEVEL_1,
  answerCsrf,
  failWith,
  http,
  me,
  openSignedIn,
  provideTestApp,
  settle,
  textOf,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';

const OTHER = memberInfo({
  userId: OTHER_ID,
  name: 'Zweite Person',
  email: 'zwei@example.com',
  role: 'member',
  canEdit: false,
});

const sharedUser = (role: 'admin' | 'member' = 'admin') =>
  withHouseholds(
    me({}, 'en'),
    [privateSummary(), sharedSummary({ role, canEdit: role === 'admin' })],
    SHARED_ID,
  );

describe('S13 household', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp({ routes }) }));
  afterEach(() => http().verify());

  async function openShared(
    role: 'admin' | 'member',
    invitations: HouseholdInvitationInfo[] | null,
  ) {
    const page = await openSignedIn('/household', null, sharedUser(role));
    const summary = sharedSummary({ role, canEdit: role === 'admin' });
    const self = memberInfo({ role, canEdit: role === 'admin', email: null });
    await answerHousehold(detailOf(summary), [self, OTHER], invitations);
    await page.refresh();
    return page;
  }

  it('shows the private household with only the user and explains sharing', async () => {
    const { root, refresh } = await openSignedIn('/household');
    await answerHousehold(detailOf(privateSummary()), [memberInfo()]);
    await refresh();
    expect(root.querySelectorAll(LEVEL_1)).toHaveLength(1);
    expect(textOf(root.querySelector(LEVEL_1))).toBe('Household');
    const card = root.querySelector('pn-card');
    expect(textOf(card)).toContain('Private');
    expect(textOf(card)).toContain('Only for you');
    expect(textOf(root.querySelector('.ft-members'))).toContain('Test User (you)');
    expect(textOf(root.querySelector('.ft-members'))).toContain('Manager');
    expect(textOf(root)).toContain('Your private household is only for you.');
    expect(textOf(root)).not.toContain('Invitations');
    http().expectNone(`/api/households/${PRIVATE_ID}/invitations?page=1&pageSize=100`);
  });

  it('shows members with role and permission, and open invitations to admins', async () => {
    const { root } = await openShared('admin', [
      invitationInfo(),
      invitationInfo({
        id: 'a',
        via: 'email',
        email: 'drei@example.com',
        status: 'expired',
        expiresAt: '2026-12-05T08:00:00.000Z',
      }),
      invitationInfo({ id: 'b', status: 'accepted' }),
      invitationInfo({ id: 'c', status: 'revoked' }),
    ]);
    const card = root.querySelector('pn-card');
    expect(textOf(card)).toContain('Wir zwei');
    expect(textOf(card)).toContain('2 members · Manager');
    const members = [...root.querySelectorAll('.ft-members pn-list-row')].map((r) => [
      textOf(r.querySelector('.pn-row-title')),
      textOf(r.querySelector('.pn-row-sub')),
    ]);
    expect(members).toEqual([
      ['Test User (you)', 'Manager'],
      ['Zweite Person', 'Member · View only'],
    ]);
    const invitations = [...root.querySelectorAll('.ft-invitations pn-list-row')].map((r) =>
      textOf(r),
    );
    expect(invitations).toHaveLength(2);
    expect(invitations[0]).toContain('Invitation by link');
    expect(invitations[0]).toContain('Valid until 17 December');
    expect(invitations[0]).toContain('Open');
    expect(invitations[1]).toContain('drei@example.com');
    expect(invitations[1]).toContain('Expired');
  });

  it('shows no invitations and asks for none as a member', async () => {
    const { root } = await openShared('member', null);
    expect(textOf(root)).not.toContain('Invitations');
    expect(textOf(root.querySelector('pn-card'))).toContain('2 members');
    expect(textOf(root.querySelector('pn-card'))).not.toContain('Manager');
  });

  it('switches the household from the card (B17) and shows the new one', async () => {
    const { root, refresh } = await openSignedIn(
      '/household',
      null,
      withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()], PRIVATE_ID),
    );
    await answerHousehold(detailOf(privateSummary()), [memberInfo()]);
    await refresh();
    const card = root.querySelector('pn-card');
    [...(card?.querySelectorAll('button') ?? [])]
      .find((b) => textOf(b) === 'Switch household')
      ?.click();
    await refresh();
    http().expectOne('/api/households').flush([privateSummary(), sharedSummary()]);
    await refresh();
    const rows = [...document.querySelectorAll<HTMLElement>('[role="dialog"] pn-list-row')];
    rows[1]?.querySelector('button')?.click();
    await answerCsrf();
    http()
      .expectOne({ method: 'PATCH', url: '/api/me/preferences' })
      .flush({ ...me().preferences, activeHouseholdId: SHARED_ID });
    await refresh();
    await answerHousehold(detailOf(sharedSummary()), [memberInfo(), OTHER], []);
    await refresh();
    expect(textOf(root.querySelector('pn-card'))).toContain('Wir zwei');
  });

  it('offers to try again when loading fails', async () => {
    const { root, refresh } = await openSignedIn('/household');
    failWith(`/api/households/${PRIVATE_ID}`, 500, ErrorCode.INTERNAL_ERROR);
    http().expectOne(`/api/households/${PRIVATE_ID}/members`).flush([memberInfo()]);
    await refresh();
    const banner = root.querySelector('pn-banner');
    expect(textOf(banner)).toContain('Something went wrong.');
    banner?.querySelector('button')?.click();
    await refresh();
    await answerHousehold(detailOf(privateSummary()), [memberInfo()]);
    await refresh();
    expect(root.querySelector('pn-banner')).toBeNull();
    expect(textOf(root.querySelector('.ft-members'))).toContain('Test User (you)');
  });

  it('leaves the page when the household is gone (404) and reads the households again', async () => {
    const { refresh } = await openSignedIn('/household', null, sharedUser());
    failWith(`/api/households/${SHARED_ID}`, 404, ErrorCode.NOT_FOUND);
    failWith(`/api/households/${SHARED_ID}/members`, 404, ErrorCode.NOT_FOUND);
    await settle();
    http()
      .expectOne('/api/auth/me')
      .flush(withHouseholds(me({}, 'en'), [privateSummary()]));
    await settle();
    http().expectOne('/api/households').flush([privateSummary()]);
    await refresh();
    expect(TestBed.inject(Router).url).toBe('/more');
  });
});
