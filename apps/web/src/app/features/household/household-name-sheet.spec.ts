import { TestBed } from '@angular/core/testing';
import { ErrorCode, type HouseholdDetail } from '@fintrack/shared';
import { PnToast } from '@manni2805/pane';
import {
  PRIVATE_ID,
  SHARED_ID,
  detailOf,
  openSheet,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import { withoutLoadingStates } from '../../../testing/loading-states';
import {
  answerCsrf,
  click,
  failWith,
  field,
  fieldOf,
  focused,
  http,
  me,
  provideTestApp,
  settle,
  startSession,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { HouseholdsService } from '../../core/households/households.service';
import { HouseholdNameSheet, type HouseholdNameSheetData } from './household-name-sheet';

describe('B18 create household and B19 rename household', () => {
  withoutLoadingStates();
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp() }));
  afterEach(() => {
    http().verify();
    document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove());
  });

  async function open(data: HouseholdNameSheetData = {}) {
    await startSession({}, withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()]));
    return openSheet<HouseholdDetail>(HouseholdNameSheet, data);
  }

  it('B18: explains the role and refuses an empty name without asking the API', async () => {
    const { sheet, refresh } = await open();
    expect(textOf(sheet)).toContain('You’ll manage this household');
    click(sheet, 'Create household');
    await refresh();
    expect(textOf(fieldOf(sheet, 'name'))).toContain('Fill in this field.');
    expect(focused()).toBe('name');
    http().expectNone('/api/households');
  });

  it('B18: shows HOUSEHOLD_NAME_TAKEN at the field and keeps the input', async () => {
    const { sheet, refresh } = await open();
    typeInto(sheet, 'name', 'Wir zwei');
    await refresh();
    click(sheet, 'Create household');
    await answerCsrf();
    failWith({ method: 'POST', url: '/api/households' }, 400, ErrorCode.VALIDATION_FAILED, {
      errors: { name: field('HOUSEHOLD_NAME_TAKEN') },
    });
    await refresh();
    expect(textOf(fieldOf(sheet, 'name'))).toContain(
      'You already have a household with this name.',
    );
    expect(focused()).toBe('name');
    expect(sheet.querySelector<HTMLInputElement>('input[name="name"]')?.value).toBe('Wir zwei');
  });

  it('B18: creates the household, refreshes the session and closes with it', async () => {
    const { sheet, refresh, ref } = await open();
    const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
    typeInto(sheet, 'name', '  Familie  ');
    await refresh();
    click(sheet, 'Create household');
    await answerCsrf();
    const post = http().expectOne({ method: 'POST', url: '/api/households' });
    expect(post.request.body).toEqual({ name: 'Familie' });
    post.flush(detailOf(sharedSummary({ name: 'Familie', memberCount: 1 })));
    await settle();
    http()
      .expectOne('/api/auth/me')
      .flush(withHouseholds(me(), [privateSummary(), sharedSummary()], SHARED_ID));
    await settle();
    http().expectOne('/api/households').flush([privateSummary(), sharedSummary()]);
    await refresh();
    expect((await ref.closed)?.id).toBe(SHARED_ID);
    expect(toast).toHaveBeenCalledWith('Household created', expect.anything());
    expect(TestBed.inject(HouseholdsService).activeId()).toBe(SHARED_ID);
  });

  it('B18: keeps the input and says "Not saved" when saving fails', async () => {
    const { sheet, refresh } = await open();
    typeInto(sheet, 'name', 'Familie');
    await refresh();
    click(sheet, 'Create household');
    await answerCsrf();
    failWith({ method: 'POST', url: '/api/households' }, 500, ErrorCode.INTERNAL_ERROR);
    await refresh();
    expect(textOf(sheet.querySelector('pn-banner'))).toContain('Not saved');
    expect(sheet.querySelector<HTMLInputElement>('input[name="name"]')?.value).toBe('Familie');
    expect(focused()).toBe('Create household');
  });

  it('disables the primary action offline and names the reason', async () => {
    const offline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { sheet } = await open();
    const primary = [...sheet.querySelectorAll('button')].find(
      (b) => textOf(b) === 'Create household',
    );
    expect(primary?.disabled).toBe(true);
    const line = sheet.querySelector('[pnSheetOffline]');
    expect(textOf(line)).toContain('You are offline.');
    expect(primary?.getAttribute('aria-describedby')).toBe(line?.id);
    offline.mockRestore();
  });

  it('B19: shows the translated name of the private household and saves a new one', async () => {
    const { sheet, refresh, ref } = await open({ household: privateSummary() });
    const input = sheet.querySelector<HTMLInputElement>('input[name="name"]');
    expect(input?.value).toBe('Private');
    expect(textOf(sheet)).not.toContain('You’ll manage');
    typeInto(sheet, 'name', 'Zuhause');
    await refresh();
    click(sheet, 'Save name');
    await answerCsrf();
    const patch = http().expectOne({ method: 'PATCH', url: `/api/households/${PRIVATE_ID}` });
    expect(patch.request.body).toEqual({ name: 'Zuhause' });
    patch.flush(detailOf(privateSummary({ name: 'Zuhause' })));
    await settle();
    http()
      .expectOne('/api/auth/me')
      .flush(withHouseholds(me(), [privateSummary({ name: 'Zuhause' }), sharedSummary()]));
    await settle();
    http()
      .expectOne('/api/households')
      .flush([privateSummary({ name: 'Zuhause' }), sharedSummary()]);
    expect((await ref.closed)?.name).toBe('Zuhause');
    expect(TestBed.inject(HouseholdsService).active()?.name).toBe('Zuhause');
  });

  it('B19: closes when the household is gone (404) and reads the households again', async () => {
    const { sheet, refresh, ref } = await open({ household: sharedSummary() });
    typeInto(sheet, 'name', 'Neu');
    await refresh();
    click(sheet, 'Save name');
    await answerCsrf();
    failWith({ method: 'PATCH', url: `/api/households/${SHARED_ID}` }, 404, ErrorCode.NOT_FOUND);
    await settle();
    http()
      .expectOne('/api/auth/me')
      .flush(withHouseholds(me(), [privateSummary()]));
    await settle();
    http().expectOne('/api/households').flush([privateSummary()]);
    expect(await ref.closed).toBeUndefined();
  });
});
