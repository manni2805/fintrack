import { TestBed } from '@angular/core/testing';
import { ErrorCode, type ExemptionYearInfo, type PersonInfo } from '@fintrack/shared';
import { PnToast } from '@manni2805/pane/toast';
import {
  ALLOWANCES,
  ALLOWANCES_URL,
  NOW,
  PERSONS_URL,
  YEARS_URL,
  alex,
  holderOf,
  mia,
  sam,
  withOrders,
  yearInfo,
  yearUrl,
} from '../../../testing/exemption';
import {
  PRIVATE_ID,
  SHARED_ID,
  openSheet,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import { withoutLoadingStates } from '../../../testing/loading-states';
import {
  answerCsrf,
  button,
  choose,
  click,
  failWith,
  field,
  focused,
  http,
  me,
  problem,
  provideTestApp,
  settle,
  startSession,
  textOf,
} from '../../../testing/test-app';
import { SessionService } from '../../core/auth/session.service';
import { CLOCK } from '../../core/clock';
import { ExemptionService } from '../../core/exemption/exemption.service';
import { AssessmentSheet } from './assessment-sheet';

const PARTNER = 'Partner';
const HOLDERS_URL = `/api/households/${PRIVATE_ID}/exemption-holders`;
const POST = { method: 'POST', url: YEARS_URL };
const filled = (taxYear: number, persons: PersonInfo[], distributedCents = 50_000) =>
  yearInfo(taxYear, persons, { orderCount: 1, distributedCents });

describe('B15 assessment sheet', () => {
  withoutLoadingStates();
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [...provideTestApp(), { provide: CLOCK, useValue: () => NOW }],
    }),
  );
  afterEach(() => {
    vi.restoreAllMocks();
    // Another holder may be shared elsewhere; the specs about that answer.
    http().match(HOLDERS_URL);
    http().verify();
    document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove());
  });

  const user = withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()], PRIVATE_ID);
  const answerLists = (years: ExemptionYearInfo[], persons = [alex, sam, mia]) => {
    http().expectOne(PERSONS_URL).flush(persons);
    http().expectOne(YEARS_URL).flush(years);
  };
  const radios = (sheet: HTMLElement) =>
    [...sheet.querySelectorAll('pn-radio-group label')].map(textOf);
  const pick = (sheet: HTMLElement, text: string) =>
    [...sheet.querySelectorAll<HTMLElement>('pn-radio-group label')]
      .find((label) => textOf(label).startsWith(text))
      ?.querySelector('input')
      ?.click();
  const banner = (sheet: HTMLElement) => textOf(sheet.querySelector('pn-banner'));
  const partner = (sheet: HTMLElement) =>
    textOf(sheet.querySelector<HTMLSelectElement>('pn-select select')?.selectedOptions[0]);
  const save = (sheet: HTMLElement) => button(sheet, 'Save');
  const patch = (year: ExemptionYearInfo) => ({ method: 'PATCH', url: yearUrl(year.id) });

  async function open(
    persons: PersonInfo[],
    years: ExemptionYearInfo[],
    { taxYear = 2026, allowances = true } = {},
  ) {
    await startSession({}, user);
    void TestBed.inject(ExemptionService).load();
    answerLists(years);
    await settle();
    const addPerson = vi.fn<() => Promise<PersonInfo | undefined>>();
    const data = { householdId: PRIVATE_ID, persons, taxYear, addPerson };
    const opened = await openSheet<ExemptionYearInfo>(AssessmentSheet, data);
    if (allowances) http().expectOne(ALLOWANCES_URL).flush(ALLOWANCES);
    else failWith(ALLOWANCES_URL, 500, ErrorCode.INTERNAL_ERROR);
    await opened.refresh();
    return { ...opened, addPerson };
  }
  /** Chooses joint assessment with somebody. */
  async function joint({ sheet, refresh }: Awaited<ReturnType<typeof open>>, name = 'Sam') {
    pick(sheet, 'Joint');
    await refresh();
    choose(sheet, PARTNER, name);
    await refresh();
  }

  it('shows the amounts of the tax year, not of today', async () => {
    const { sheet } = await open([alex], [filled(2022, [alex])], { taxYear: 2022 });
    expect(textOf(sheet)).toContain('Tax exemption 2022 · Alex');
    expect(radios(sheet)).toEqual(['Single (€801.00)', 'Joint (€1,602.00)']);
  });

  it('works without the amounts', async () => {
    const { sheet } = await open([alex], [], { allowances: false });
    expect(radios(sheet).map((text) => text.replace(/\u00AD/g, ''))).toEqual([
      'Single assessment',
      'Joint assessment',
    ]);
  });

  it('has only “Save”, disabled until something changes', async () => {
    const { sheet, refresh } = await open([alex], [filled(2026, [alex])]);
    expect([...sheet.querySelectorAll('.pn-sheet-actions button')].map(textOf)).toEqual(['Save']);
    expect(save(sheet)?.disabled).toBe(true);
    pick(sheet, 'Joint');
    await refresh();
    expect(save(sheet)?.disabled).toBe(false);
    pick(sheet, 'Single');
    await refresh();
    expect(save(sheet)?.disabled).toBe(true);
  });

  it('offers everybody but the first person, and needs one', async () => {
    const opened = await open([alex], [filled(2026, [alex])]);
    const { sheet, refresh } = opened;
    expect(sheet.querySelector('pn-select')).toBeNull();
    pick(sheet, 'Joint');
    await refresh();
    const options = [...(sheet.querySelector('select')?.options ?? [])].map((one) => textOf(one));
    expect(options).toEqual(['Choose person', 'Sam', 'Mia', 'Add person …']);
    click(sheet, 'Save');
    await refresh();
    expect(textOf(sheet.querySelector('pn-select'))).toContain('Fill in this field.');
    expect(focused()).toBe('partner');
  });

  it('chooses a person who is added here', async () => {
    const opened = await open([alex], [filled(2026, [alex])]);
    const lou = { ...mia, id: '0193c000-0000-7000-8000-00000000000d', name: 'Lou' };
    opened.addPerson.mockImplementation(async () => {
      const adding = TestBed.inject(ExemptionService).addPerson(PRIVATE_ID, lou);
      await answerCsrf();
      http().expectOne({ method: 'POST', url: PERSONS_URL }).flush(lou);
      return adding;
    });
    await joint(opened, 'Add person …');
    await settle(6);
    await opened.refresh();
    expect(partner(opened.sheet)).toBe('Lou');
  });

  it('keeps the partner when adding a person is cancelled', async () => {
    const opened = await open([alex], [filled(2026, [alex])]);
    opened.addPerson.mockResolvedValue(undefined);
    await joint(opened);
    choose(opened.sheet, PARTNER, 'Add person …');
    await opened.refresh();
    expect(opened.addPerson).toHaveBeenCalled();
    expect(partner(opened.sheet)).toBe('Sam');
  });

  it('moves the year to the couple', async () => {
    const show = vi.spyOn(TestBed.inject(PnToast), 'show');
    const year = filled(2026, [alex]);
    const opened = await open([alex], [year]);
    await joint(opened);
    click(opened.sheet, 'Save');
    await answerCsrf();
    const request = http().expectOne(patch(year));
    expect(request.request.body).toEqual({ personIds: [alex.id, sam.id] });
    const moved = { ...withOrders(yearInfo(2026, [alex, sam]), []), id: year.id };
    request.flush(moved);
    await opened.refresh();
    await expect(opened.ref.closed).resolves.toMatchObject({ holder: { assessment: 'joint' } });
    expect(show).toHaveBeenCalledWith('Assessment saved', { tone: 'success' });
  });

  it('starts the year when there is none, with the same id after a lost answer', async () => {
    const opened = await open([alex], []);
    await joint(opened);
    click(opened.sheet, 'Save');
    await answerCsrf();
    const first = http().expectOne(POST);
    expect(first.request.body).toMatchObject({ taxYear: 2026, personIds: [alex.id, sam.id] });
    first.error(new ProgressEvent('error'));
    await opened.refresh();
    expect(banner(opened.sheet)).toContain('Not saved');
    click(opened.sheet, 'Save');
    await settle();
    expect(http().expectOne(POST).request.body).toEqual(first.request.body);
  });

  it('changes a year that was started elsewhere meanwhile', async () => {
    const opened = await open([alex], []);
    await joint(opened);
    click(opened.sheet, 'Save');
    await answerCsrf();
    failWith(POST, 409, ErrorCode.EXEMPTION_YEAR_EXISTS);
    await settle();
    const year = filled(2026, [alex]);
    // Once for the year itself, once for the sheet.
    answerLists([year]);
    await settle();
    answerLists([year]);
    await opened.refresh();
    expect(banner(opened.sheet)).toContain('already a tax exemption');
    click(opened.sheet, 'Save');
    await settle();
    http().expectOne(patch(year));
  });

  describe('a partner with a year', () => {
    const own = filled(2026, [alex]);

    it('is refused before saving when they have orders', async () => {
      const opened = await open([alex], [own, filled(2026, [sam])]);
      await joint(opened);
      expect(banner(opened.sheet)).toContain('Sam already has own orders for 2026.');
      expect(banner(opened.sheet)).toContain('choose joint assessment from 2027');
      expect(save(opened.sheet)?.disabled).toBe(true);
      choose(opened.sheet, PARTNER, 'Mia');
      await opened.refresh();
      expect(banner(opened.sheet)).toBe('');
      expect(save(opened.sheet)?.disabled).toBe(false);
    });

    it('is refused after saving when only the API knows, without losing the focus', async () => {
      const opened = await open([alex], [own]);
      await joint(opened);
      button(opened.sheet, 'Save')?.focus();
      click(opened.sheet, 'Save');
      await answerCsrf();
      failWith(patch(own), 409, ErrorCode.EXEMPTION_PARTNER_HAS_YEAR);
      await opened.refresh();
      answerLists([own, filled(2026, [sam])]);
      await opened.refresh();
      expect(opened.sheet.querySelectorAll('pn-banner')).toHaveLength(1);
      expect(banner(opened.sheet)).toContain('Sam already has own orders for 2026.');
      expect(save(opened.sheet)?.disabled).toBe(true);
      expect(focused()).toBe('partner');
    });

    it.each([
      ['alone', [sam], ''],
      ['with somebody else', [sam, mia], 'The joint assessment of Sam & Mia for 2026'],
    ])('loses one without orders, %s', async (_, persons, text) => {
      const empty = yearInfo(2026, persons);
      const opened = await open([alex], [own, empty]);
      await joint(opened);
      expect(banner(opened.sheet)).toContain(text);
      click(opened.sheet, 'Save');
      await answerCsrf();
      http()
        .expectOne({ method: 'DELETE', url: yearUrl(empty.id) })
        .flush(null);
      await settle();
      http().expectOne(patch(own));
    });
  });

  describe('back to single', () => {
    const couple = (cents: number) => filled(2026, [alex, sam], cents);

    it('says with whom the orders stay', async () => {
      const year = couple(100_000);
      const { sheet, refresh } = await open([alex, sam], [year]);
      expect(partner(sheet)).toBe('Sam');
      pick(sheet, 'Single');
      await refresh();
      expect(textOf(sheet)).toContain('The orders stay with Alex.');
      click(sheet, 'Save');
      await answerCsrf();
      expect(http().expectOne(patch(year)).request.body).toEqual({ personIds: [alex.id] });
    });

    it('is refused with the amount that must go', async () => {
      const { sheet, refresh } = await open([alex, sam], [couple(150_000)]);
      pick(sheet, 'Single');
      await refresh();
      expect(banner(sheet)).toContain('€1,500.00');
      expect(banner(sheet)).toContain('Lower or delete orders by €500.00 first.');
      expect(save(sheet)?.disabled).toBe(true);
    });

    it('is refused with it too when only the API knows', async () => {
      const year = couple(100_000);
      const opened = await open([alex, sam], [year], { allowances: false });
      pick(opened.sheet, 'Single');
      await opened.refresh();
      click(opened.sheet, 'Save');
      await answerCsrf();
      http()
        .expectOne(patch(year))
        .flush(
          {
            ...problem(422, ErrorCode.EXEMPTION_ALLOWANCE_EXCEEDED),
            params: { allowanceCents: 100_000, distributedCents: 150_000 },
          },
          { status: 422, statusText: 'Unprocessable' },
        );
      await opened.refresh();
      expect(banner(opened.sheet)).toContain('by €500.00 first');
      expect(focused()).not.toBe('nothing');
      answerLists([couple(150_000)]);
    });
  });

  describe('where the tax exemption can be seen afterwards', () => {
    const sharesUrl = (holder: string) => `/api/exemption-holders/${holder}/shares`;
    const shares = (...ids: string[]) =>
      ids.map((householdId) => ({ householdId, createdAt: '2026-12-01T08:00:00.000Z' }));

    /** Chooses joint assessment with Sam; `joint` is `null` when the couple is no holder yet. */
    async function change(single: string[], couple: string[] | null) {
      const opened = await open([alex], [filled(2026, [alex])]);
      await joint(opened);
      const holders = [holderOf(alex), ...(couple ? [holderOf(alex, sam)] : [])];
      http().expectOne(HOLDERS_URL).flush(holders);
      await settle();
      http()
        .expectOne(sharesUrl('holder-alex'))
        .flush(shares(...single));
      if (couple)
        http()
          .expectOne(sharesUrl('holder-alex-sam'))
          .flush(shares(...couple));
      await opened.refresh();
      return opened;
    }

    it('says that the joint one is not shared, unlike the single one', async () => {
      const { sheet } = await change([SHARED_ID], null);
      expect(banner(sheet)).toBe(
        'The joint tax exemption is not shared in any household yet. You can change that with … → Show in households.',
      );
    });

    it('names the households that will see the joint one', async () => {
      const { sheet } = await change([], [SHARED_ID]);
      expect(banner(sheet)).toBe('The joint tax exemption is shared in: Wir zwei.');
    });

    it.each([
      ['both nowhere', [], null],
      ['both in the same households', [SHARED_ID], [SHARED_ID]],
    ])('says nothing when they are shared %s', async (_, single, couple) => {
      const { sheet } = await change(single, couple);
      expect(sheet.querySelector('pn-banner')).toBeNull();
    });

    it('says it too on the way back to single', async () => {
      const opened = await open([alex, sam], [filled(2026, [alex, sam])]);
      pick(opened.sheet, 'Single');
      await opened.refresh();
      http()
        .expectOne(HOLDERS_URL)
        .flush([holderOf(alex), holderOf(alex, sam)]);
      await settle();
      http().expectOne(sharesUrl('holder-alex')).flush(shares(SHARED_ID));
      http().expectOne(sharesUrl('holder-alex-sam')).flush([]);
      await opened.refresh();
      expect(banner(opened.sheet)).toBe('The tax exemption of Alex is shared in: Wir zwei.');
    });

    it('says nothing when it cannot be read; saving still works', async () => {
      const opened = await open([alex], [filled(2026, [alex])]);
      await joint(opened);
      failWith(HOLDERS_URL, 500, ErrorCode.INTERNAL_ERROR);
      await opened.refresh();
      expect(opened.sheet.querySelector('pn-banner')).toBeNull();
      expect(save(opened.sheet)?.disabled).toBe(false);
    });
  });

  it('says at the partner that they no longer exist', async () => {
    const year = filled(2026, [alex]);
    const opened = await open([alex], [year]);
    await joint(opened);
    click(opened.sheet, 'Save');
    await answerCsrf();
    http()
      .expectOne(patch(year))
      .flush(problem(400, ErrorCode.VALIDATION_FAILED, { personIds: field('PERSON_UNKNOWN') }), {
        status: 400,
        statusText: 'Bad Request',
      });
    await opened.refresh();
    answerLists([year], [alex, mia]);
    await opened.refresh();
    expect(textOf(opened.sheet.querySelector('pn-select'))).toContain('Choose another person.');
    expect(focused()).toBe('partner');
  });

  it('cannot be saved offline and says why', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { sheet } = await open([alex], []);
    const hint = sheet.querySelector(`#${save(sheet)?.getAttribute('aria-describedby') ?? 'none'}`);
    expect(save(sheet)?.disabled).toBe(true);
    expect(textOf(hint)).toContain('You are offline');
  });

  it('closes when another household becomes the active one', async () => {
    const { ref } = await open([alex], []);
    TestBed.inject(SessionService).updatePreferences({
      ...user.preferences,
      activeHouseholdId: SHARED_ID,
    });
    await expect(ref.closed).resolves.toBeUndefined();
  });
});
