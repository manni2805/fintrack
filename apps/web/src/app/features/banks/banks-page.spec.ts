import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { BANKS, ErrorCode, type MeResponse } from '@fintrack/shared';
import { PnDialog } from '@manni2805/pane/dialog';
import { bankList, banksUrl, logoUrl, tilesIn } from '../../../testing/banks';
import {
  PRIVATE_ID,
  SHARED_ID,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import { loadPages } from '../../../testing/load-pages';
import {
  LEVEL_1,
  answerCsrf,
  click,
  failWith,
  http,
  me,
  openSignedIn,
  provideTestApp,
  textOf,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { Connectivity } from '../../core/network/connectivity';

/** In the shared household, with this role. */
const shared = (role: 'admin' | 'member') =>
  withHouseholds(
    me({}, 'en'),
    [privateSummary(), sharedSummary({ role, canEdit: false })],
    SHARED_ID,
  );

describe('S17 banks and logos', () => {
  loadPages(routes, 'settings', 'settings/banks');
  beforeEach(() =>
    TestBed.configureTestingModule({ providers: provideTestApp({ routes, banks: 'backend' }) }),
  );
  afterEach(() => http().verify());

  const rows = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('pn-list-row')];

  async function open(user: MeResponse = me({}, 'en'), logos = bankList({ dkb: 'v1' })) {
    const page = await openSignedIn('/settings/banks', null, user);
    http()
      .expectOne(banksUrl(user.activeHouseholdId ?? PRIVATE_ID))
      .flush(logos);
    await page.refresh();
    return page;
  }

  it('opens from S16, and Back leads there again', async () => {
    const { root, refresh } = await openSignedIn('/settings');
    rows(root)
      .find((row) => textOf(row) === 'Banks & logos')
      ?.querySelector('button')
      ?.click();
    await vi.waitFor(() => http().expectOne(banksUrl()).flush(bankList()));
    await refresh();
    const router = TestBed.inject(Router);
    expect(router.url).toBe('/settings/banks');
    expect(textOf(root.querySelector(LEVEL_1))).toBe('Banks & logos');
    root.querySelector<HTMLButtonElement>('button[aria-label="Back"]')?.click();
    await refresh();
    expect(router.url).toBe('/settings');
  });

  it('has the bell in its header, whose page leads Back here', async () => {
    const { root, refresh } = await open();
    const group = root.querySelector('ft-page-header pn-icon-group');
    expect(group?.firstElementChild?.matches('ft-notification-bell')).toBe(true);
    group?.querySelector('button')?.click();
    await refresh();
    const router = TestBed.inject(Router);
    expect(router.url).toBe('/notifications');
    root.querySelector<HTMLButtonElement>('button[aria-label="Back"]')?.click();
    await refresh();
    expect(router.url).toBe('/settings/banks');
    http().expectOne(banksUrl()).flush(bankList());
    await refresh();
  });

  it('lists the whole catalogue with the logo or the initials, and says which it is', async () => {
    const { root } = await open();
    expect(rows(root).map((row) => textOf(row.querySelector('.pn-row-title')))).toEqual(
      BANKS.map(({ name }) => name),
    );
    const sources = rows(root).map((row) => textOf(row.querySelector('.pn-row-sub')));
    expect(sources.filter((source) => source === 'Own logo')).toHaveLength(1);
    expect(sources.filter((source) => source === 'Initials')).toHaveLength(BANKS.length - 1);
    expect(tilesIn(root)).toMatchObject({
      DKB: `${logoUrl('dkb')}?v=v1`,
      'Deutsche Bank': 'DB',
    });
  });

  it.each(['admin', 'member'] as const)('never cuts the name of a bank (%s)', async (role) => {
    const { root } = await open(shared(role));
    const names = root.querySelectorAll('.pn-row-title > .ft-row-title-wrap.ft-long-name');
    expect(names).toHaveLength(BANKS.length);
  });

  it('says to which household the logos belong', async () => {
    const { root } = await open();
    expect(textOf(root)).toContain('These logos belong to your private household.');
    expect(textOf(root)).not.toContain('Only managers');
  });

  it('opens B27 for a manager, and the row follows a change there', async () => {
    const { root, refresh } = await open(shared('admin'));
    const row = rows(root).find((one) => textOf(one.querySelector('.pn-row-title')) === 'DKB');
    row?.querySelector('button')?.click();
    await refresh();
    const sheet = document.body.querySelector<HTMLElement>('.pn-sheet');
    expect(textOf(sheet?.querySelector('h2'))).toBe('DKB');
    vi.spyOn(TestBed.inject(PnDialog), 'confirm').mockResolvedValue(true);
    click(sheet!, 'Remove own logo');
    await answerCsrf();
    http()
      .expectOne({ method: 'DELETE', url: logoUrl('dkb', SHARED_ID) })
      .flush(null, { status: 204, statusText: 'No Content' });
    await refresh();
    expect(tilesIn(root)['DKB']).toBe('D');
    sheet?.remove();
  });

  it('shows a member of a shared household everything, and no way to change it', async () => {
    const { root } = await open(shared('member'));
    expect(textOf(root)).toContain('These logos belong to the household “Wir zwei”.');
    expect(textOf(root)).toContain('Only managers can change them.');
    expect(tilesIn(root)['DKB']).toBe(`${logoUrl('dkb', SHARED_ID)}?v=v1`);
    expect(root.querySelectorAll('button.pn-row')).toHaveLength(0);
  });

  it('offers to try again when the banks cannot be read', async () => {
    const { root, refresh } = await openSignedIn('/settings/banks');
    failWith(banksUrl(), 500, ErrorCode.INTERNAL_ERROR);
    await refresh();
    click(root, 'Retry');
    await refresh();
    http().expectOne(banksUrl()).flush(bankList());
    await refresh();
    expect(root.querySelector('pn-banner')).toBeNull();
    expect(rows(root)).toHaveLength(BANKS.length);
  });

  it('shows the initials offline, with the banner and without a picture', async () => {
    const { root, refresh } = await open();
    TestBed.inject(Connectivity).lost();
    await refresh();
    expect(root.querySelector('ft-offline-banner')).not.toBeNull();
    expect(root.querySelector('pn-list-row img')).toBeNull();
    expect(tilesIn(root)['DKB']).toBe('D');
  });
});
