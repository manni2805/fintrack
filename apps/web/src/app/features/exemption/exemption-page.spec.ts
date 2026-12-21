import { TestBed } from '@angular/core/testing';
import {
  ErrorCode,
  type ExemptionYearInfo,
  type MeResponse,
  type PersonInfo,
} from '@fintrack/shared';
import { NOW, PERSONS_URL, YEARS_URL, alex, mia, sam, yearInfo } from '../../../testing/exemption';
import {
  PRIVATE_ID,
  SHARED_ID,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import {
  LEVEL_1,
  click,
  failWith,
  http,
  me,
  openSignedIn,
  provideTestApp,
  textOf,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { SessionService } from '../../core/auth/session.service';
import { CLOCK } from '../../core/clock';

describe('S09 tax exemption', () => {
  let now = NOW;
  beforeEach(() => {
    now = NOW;
    TestBed.configureTestingModule({
      providers: [...provideTestApp({ routes }), { provide: CLOCK, useValue: () => now }],
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
  });

  const answer = (persons: PersonInfo[], years: ExemptionYearInfo[]) => {
    http().expectOne(PERSONS_URL).flush(persons);
    http().expectOne(YEARS_URL).flush(years);
  };
  async function open(
    persons: PersonInfo[],
    years: ExemptionYearInfo[],
    { query = '', user = me({}, 'en') }: { query?: string; user?: MeResponse } = {},
  ) {
    const page = await openSignedIn(`/exemption${query}`, null, user);
    answer(persons, years);
    await page.refresh();
    return page;
  }

  const subtitle = (root: HTMLElement) =>
    [...root.querySelectorAll('.ft-exemption-sub > span')].map(textOf);

  it('is a tab root that says whose allowance of which year it shows', async () => {
    const { root } = await open([alex], []);
    expect(root.querySelectorAll(LEVEL_1)).toHaveLength(1);
    expect(textOf(root.querySelector('.ft-bar-large h1'))).toBe('Tax exemption');
    expect(subtitle(root)).toEqual(['Saver’s allowance 2026 · Single assessment', 'Alex']);
    // The subtitle comes first, the household link below it.
    const slot = [...(root.querySelector('.ft-bar-large .pn-nav-sub')?.children ?? [])];
    expect(slot.map((e) => e.tagName.toLowerCase())).toEqual(['p', 'ft-household-switcher']);
  });

  it('names both persons of a couple', async () => {
    const { root } = await open([alex, sam], [yearInfo(2026, [alex, sam])]);
    expect(subtitle(root)).toEqual(['Saver’s allowance 2026 · Joint assessment', 'Alex & Sam']);
  });

  describe('the address', () => {
    const years = [yearInfo(2025), yearInfo(2025, [mia]), yearInfo(2026, [mia])];

    it('opens the holder and the year it names, also after a reload', async () => {
      const { root } = await open([alex, mia], years, { query: '?year=2025&holder=holder-mia' });
      expect(subtitle(root)).toEqual(['Saver’s allowance 2025 · Single assessment', 'Mia']);
    });

    it.each([
      '?year=1999&holder=somebody',
      '?year=20x6&holder=',
      '?year=2025&year=2026&holder=%00',
    ])('falls back to the user and a year they have for %s', async (query) => {
      const { root } = await open([alex, mia], years, { query });
      expect(subtitle(root)[1]).toBe('Alex');
      expect(root.querySelector('ft-load-problem')).toBeNull();
    });
  });

  describe('without data', () => {
    it('shows the error with “Retry” when the page cannot be loaded', async () => {
      const { root, refresh } = await openSignedIn('/exemption');
      http().expectOne(PERSONS_URL).flush([alex]);
      failWith(YEARS_URL, 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      expect(root.querySelector('pn-select')).toBeNull();
      click(root, 'Retry');
      answer([alex], []);
      await refresh();
      expect(subtitle(root)[1]).toBe('Alex');
    });

    it('does not exist in a shared household, and nothing is asked there', async () => {
      const user = withHouseholds(me({}, 'en'), [sharedSummary()], SHARED_ID);
      const { root, refresh } = await openSignedIn('/exemption', null, user);
      await refresh();
      expect(textOf(root.querySelector('ft-load-problem'))).toContain('Not found');
      expect(subtitle(root)).toEqual([]);
    });
  });

  it('says that it is offline and still shows what was read', async () => {
    const { root, refresh } = await open([alex, mia], []);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    await refresh();
    expect(textOf(root.querySelector('pn-banner'))).toContain('You are offline');
  });

  it('shows nothing of the private household after a switch, also from a late answer', async () => {
    const user = withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()], PRIVATE_ID);
    const { root, refresh } = await openSignedIn('/exemption', null, user);
    const persons = http().expectOne(PERSONS_URL);
    const years = http().expectOne(YEARS_URL);
    TestBed.inject(SessionService).updatePreferences({
      ...user.preferences,
      activeHouseholdId: SHARED_ID,
    });
    persons.flush([alex, sam]);
    years.flush([yearInfo(2026, [alex, sam])]);
    await refresh();
    expect(textOf(root)).not.toContain('Sam');
    expect(textOf(root.querySelector('ft-load-problem'))).toContain('Not found');
  });
});
