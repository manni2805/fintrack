import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import {
  ErrorCode,
  type ExemptionYearDetail,
  type HouseholdSharing,
  type MeResponse,
} from '@fintrack/shared';
import { PnToast } from '@manni2805/pane/toast';
import {
  NOW,
  SHARED_YEARS_URL,
  mia,
  orderInfo,
  sam,
  sharedBy,
  summaryOf,
  withOrders,
  yearInfo,
  yearUrl,
} from '../../../testing/exemption';
import {
  SHARED_ID,
  answerRefresh,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import {
  button,
  failWith,
  http,
  me,
  openSignedIn,
  provideTestApp,
  textOf,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { CLOCK } from '../../core/clock';

const HOUSEHOLDS = [privateSummary(), sharedSummary()];
const inShared = (sharing: Partial<HouseholdSharing> = {}): MeResponse =>
  withHouseholds(me({}, 'en'), HOUSEHOLDS, SHARED_ID, sharing);
const own = withOrders(yearInfo(2026), [orderInfo({ usedCents: 20_000 })]);
const theirs = sharedBy('Kim', withOrders(yearInfo(2026, [sam, mia]), [orderInfo()]));

describe('S09 tax exemption in a shared household', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [...provideTestApp({ routes }), { provide: CLOCK, useValue: () => NOW }],
    }),
  );
  afterEach(() => {
    vi.restoreAllMocks();
    // Also finds a request for persons or allowances, which nobody needs here.
    http().verify();
  });

  /** Opens the page with what is shared into the household; `shown` is the year it shows. */
  async function open(
    years: ExemptionYearDetail[],
    shown: ExemptionYearDetail | null = years[0] ?? null,
    query = '',
  ) {
    const page = await openSignedIn(`/exemption${query}`, null, inShared());
    http().expectOne(SHARED_YEARS_URL).flush(years.map(summaryOf));
    await page.refresh();
    if (shown) {
      http().expectOne(yearUrl(shown.id)).flush(shown);
      await page.refresh();
    }
    return page;
  }
  const url = () => TestBed.inject(Router).url;
  const options = (root: HTMLElement) =>
    [...root.querySelectorAll('pn-select option')].map((option) => textOf(option));

  /**
   * Nothing on the page may lead to a change: the API would answer 404. “View” (B23) changes only what
   * the user sees.
   */
  async function expectReadOnly(root: HTMLElement, refresh: () => Promise<void>) {
    root.querySelector<HTMLElement>('button[aria-label="More actions"]')?.click();
    await refresh();
    expect([...document.querySelectorAll('[role="menuitem"]')].map(textOf)).toEqual(['View']);
    expect(root.querySelector('[aria-haspopup="dialog"]:not(ft-household-switcher *)')).toBeNull();
    expect(button(root, 'Add order')).toBeUndefined();
    expect(textOf(root)).not.toContain('Add person');
    expect(textOf(root)).not.toContain('Take over');
  }

  it('shows the orders and says who shares them, without a way to change anything', async () => {
    const { root, refresh } = await open([theirs]);
    expect(textOf(root.querySelector('pn-banner'))).toBe('View only. Shared by Kim.');
    expect(textOf(root.querySelector('.ft-exemption-names'))).toBe('Sam & Mia');
    expect(textOf(root.querySelector('ft-exemption-year'))).toContain('€0.00 of €500.00');
    await expectReadOnly(root, refresh);
  });

  it('has no picker with only one choice', async () => {
    const { root } = await open([theirs]);
    expect(root.querySelector('.ft-exemption-pickers')).toBeNull();
  });

  it('shows the user’s own as shared there, not as something to change', async () => {
    const { root, refresh } = await open([own]);
    expect(textOf(root.querySelector('pn-banner'))).toContain('View only. Shared by you.');
    await expectReadOnly(root, refresh);
  });

  it('leads to an order and to the usages', async () => {
    const { root } = await open([own]);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    root.querySelector<HTMLButtonElement>('ft-exemption-year button.pn-row')?.click();
    expect(navigate.mock.lastCall?.[0]).toEqual(['/exemption/orders', 'order-ing']);
    root.querySelector<HTMLElement>('button[aria-label="Show all usages"]')?.click();
    expect(navigate.mock.lastCall?.[0]).toEqual(['/exemption/usage']);
  });

  it('offers only the holders shared, and says from whom where two look the same', async () => {
    const another = sharedBy('Noa', withOrders(yearInfo(2026, [sam]), []));
    const same = { ...another, id: 'y2', holder: { ...another.holder, id: 'h2' } };
    delete same.holder.sharedByName;
    const { root } = await open([theirs, another, same], null, '?holder=h2');
    expect(options(root)).toEqual([
      'Sam · single · from Noa',
      'Sam · single · from you',
      'Sam & Mia · joint',
    ]);
  });

  it('offers only years that are shared: another one may exist and be hidden', async () => {
    const last = sharedBy('Kim', withOrders(yearInfo(2025, [sam, mia]), [orderInfo()]));
    const { root } = await open([last]);
    expect(textOf(root.querySelector('.ft-exemption-sub'))).toContain('2025');
    expect(textOf(root)).not.toContain('2026');
  });

  it('says that a year has no orders, and offers none', async () => {
    const { root, refresh } = await open(
      [sharedBy('Kim', withOrders(yearInfo(2026, [sam]), []))],
      null,
    );
    expect(textOf(root.querySelector('pn-empty-state'))).toBe('No orders for 2026 yet');
    expect(textOf(root.querySelector('pn-banner'))).toContain('Shared by Kim');
    await expectReadOnly(root, refresh);
  });

  it('says that nothing is shared, and where to share', async () => {
    const { root, refresh } = await open([]);
    expect(textOf(root.querySelector('pn-empty-state'))).toBe(
      'No tax exemption is shared here You can share yours from your private household.',
    );
    expect(root.querySelector('pn-banner')).toBeNull();
    await expectReadOnly(root, refresh);
  });

  it('shows what is left when a share ends while the page is open', async () => {
    const { root, refresh } = await openSignedIn('/exemption', null, inShared());
    http()
      .expectOne(SHARED_YEARS_URL)
      .flush([summaryOf(theirs)]);
    await refresh();
    failWith(yearUrl(theirs.id), 404, ErrorCode.NOT_FOUND);
    await answerRefresh(inShared());
    http().expectOne(SHARED_YEARS_URL).flush([]);
    await refresh();
    expect(textOf(root)).toContain('No tax exemption is shared here');
    expect(textOf(root)).not.toContain('Kim');
    expect(textOf(root)).not.toContain('Sam');
  });

  it('is left with a message when the household switches it off meanwhile', async () => {
    const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
    const { root, refresh } = await openSignedIn('/exemption', null, inShared());
    http()
      .expectOne(SHARED_YEARS_URL)
      .flush([summaryOf(theirs)]);
    await refresh();
    failWith(yearUrl(theirs.id), 404, ErrorCode.NOT_FOUND);
    await answerRefresh(inShared({ shareExemption: false }));
    // The list was asked for again at once.
    failWith(SHARED_YEARS_URL, 404, ErrorCode.NOT_FOUND);
    await answerRefresh(inShared({ shareExemption: false }));
    await refresh();
    expect(url()).toBe('/');
    expect(toast).toHaveBeenCalledWith('The tax exemption is no longer shown in this household.', {
      tone: 'warning',
    });
    expect(textOf(root)).not.toContain('Kim');
    await vi.waitFor(() => expect(document.activeElement).not.toBe(document.body));
  });
});
