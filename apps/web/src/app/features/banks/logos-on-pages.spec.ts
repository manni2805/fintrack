import { TestBed } from '@angular/core/testing';
import { ErrorCode } from '@fintrack/shared';
import { NOW, accountInfo, goalInfo, openAccount, outdatedCash } from '../../../testing/accounts';
import { bankList, banksUrl, logoUrl, tilesIn } from '../../../testing/banks';
import {
  PERSONS_URL,
  YEARS_URL,
  alex,
  orderInfo,
  summaryOf,
  withOrders,
  yearInfo,
  yearUrl,
} from '../../../testing/exemption';
import { openGoal } from '../../../testing/goals';
import { failWith, http, openSignedIn, provideTestApp, textOf } from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { CLOCK } from '../../core/clock';
import { Connectivity } from '../../core/network/connectivity';

const ACCOUNTS = [
  accountInfo(),
  accountInfo({ id: 'b', name: 'Giro', bankKey: 'dkb' }),
  accountInfo({ id: 'c', name: 'Depot', bankKey: null, bankName: 'Bank am Platz' }),
  outdatedCash(),
];
const LOGO = `${logoUrl('ing')}?v=v1`;
const ALLOWANCES_URL = '/api/exemption-allowances';

/** The pages that show banks of the catalogue, with one own logo in the household. */
describe('own bank logos on the pages', () => {
  const setUp = (banks: ReturnType<typeof bankList> | 'backend') =>
    TestBed.configureTestingModule({
      providers: [
        ...provideTestApp({ routes, banks, accounts: ACCOUNTS }),
        { provide: CLOCK, useValue: () => NOW },
      ],
    });
  afterEach(() => {
    http().match(ALLOWANCES_URL);
    http().verify();
  });

  it('are in the list of accounts (S06), the others keep their initials', async () => {
    setUp(bankList({ ing: 'v1' }));
    const { root } = await openSignedIn('/accounts');
    expect(tilesIn(root)).toEqual({
      'Tagesgeld Urlaub': LOGO,
      Giro: 'D',
      Depot: 'BA',
      Spardose: '',
    });
    // Decoration: the row names the bank.
    expect(root.querySelector('pn-list-row img')?.getAttribute('alt')).toBe('');
    expect(root.querySelector('pn-list-row pn-avatar')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('ask for the banks once, whatever the number of accounts', async () => {
    setUp('backend');
    const { root, refresh } = await openSignedIn('/accounts');
    // One request; the accounts do not wait for it.
    const request = http().expectOne(banksUrl());
    expect(tilesIn(root)['Tagesgeld Urlaub']).toBe('I');
    request.flush(bankList({ ing: 'v1' }));
    await refresh();
    expect(tilesIn(root)['Tagesgeld Urlaub']).toBe(LOGO);
  });

  it('leave the page alone when the banks cannot be read', async () => {
    setUp('backend');
    const { root, refresh } = await openSignedIn('/accounts');
    failWith(banksUrl(), 500, ErrorCode.INTERNAL_ERROR);
    await refresh();
    expect(tilesIn(root)['Tagesgeld Urlaub']).toBe('I');
    expect(root.querySelector('pn-banner')).toBeNull();
  });

  it('give way to the initials when the picture does not load, and offline', async () => {
    setUp(bankList({ ing: 'v1' }));
    const { root, refresh } = await openSignedIn('/accounts');
    root.querySelector('pn-list-row img')?.dispatchEvent(new Event('error'));
    await refresh();
    expect(tilesIn(root)['Tagesgeld Urlaub']).toBe('I');

    const connectivity = TestBed.inject(Connectivity);
    connectivity.lost();
    await refresh();
    expect(root.querySelector('pn-list-row img')).toBeNull();
    connectivity.reached();
    await refresh();
    expect(tilesIn(root)['Tagesgeld Urlaub']).toBe(LOGO);
  });

  it('are in the details of an account (S07)', async () => {
    setUp(bankList({ ing: 'v1' }));
    const { root } = await openAccount(accountInfo());
    expect(tilesIn(root)['Bank']).toBe(LOGO);
  });

  it.each([2026, 2025])('are in the orders of %s on the tax exemption in 2026 (S09)', async (y) => {
    setUp(bankList({ ing: 'v1' }));
    const year = withOrders(yearInfo(y), [
      orderInfo(),
      orderInfo({ bankKey: null, bankName: 'Bank am Platz' }),
    ]);
    const { root, refresh } = await openSignedIn('/exemption');
    http().expectOne(PERSONS_URL).flush([alex]);
    http()
      .expectOne(YEARS_URL)
      .flush([summaryOf(year)]);
    await refresh();
    http().expectOne(yearUrl(year.id)).flush(year);
    await refresh();
    expect(tilesIn(root)).toMatchObject({ ING: LOGO, 'Bank am Platz': 'BA' });
  });
});

/** A bank that is not in the catalogue can have a name of 60 characters: it wraps, nothing is cut. */
describe('a long bank name on the pages', () => {
  const bankName = 'Raiffeisen-Volksbank Musterstadt-Beispielhausen eG';
  const account = accountInfo({ bankKey: null, bankName });
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [
        ...provideTestApp({ routes, accounts: [account] }),
        { provide: CLOCK, useValue: () => NOW },
      ],
    }),
  );
  afterEach(() => {
    http().match(ALLOWANCES_URL);
    http().verify();
  });
  const rowWith = (root: HTMLElement) =>
    [...root.querySelectorAll('pn-list-row')].find((row) => textOf(row).includes(bankName));

  it('has the whole row in the details of an account (S07)', async () => {
    const { root } = await openAccount(account);
    expect(rowWith(root)?.classList).toContain('ft-long-value-row');
  });

  it('wraps in the account of a savings goal (S03)', async () => {
    const { root } = await openGoal(goalInfo());
    expect(rowWith(root)?.classList).toContain('ft-row-sub-wrap');
  });

  it.each([2026, 2025])('wraps in the orders of %s on the tax exemption (S09)', async (y) => {
    const year = withOrders(yearInfo(y), [orderInfo({ bankKey: null, bankName })]);
    const { root, refresh } = await openSignedIn('/exemption');
    http().expectOne(PERSONS_URL).flush([alex]);
    http()
      .expectOne(YEARS_URL)
      .flush([summaryOf(year)]);
    await refresh();
    http().expectOne(yearUrl(year.id)).flush(year);
    await refresh();
    const name = rowWith(root)?.querySelector('.pn-row-title > .ft-row-title-wrap.ft-long-name');
    expect(textOf(name)).toBe(bankName);
  });
});
