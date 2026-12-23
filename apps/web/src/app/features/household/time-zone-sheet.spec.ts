import { TestBed } from '@angular/core/testing';
import { ErrorCode, type HouseholdDetail } from '@fintrack/shared';
import { PnToast } from '@manni2805/pane';
import {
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
  button,
  choose,
  click,
  failWith,
  field,
  http,
  me,
  provideTestApp,
  settle,
  startSession,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { CLOCK } from '../../core/clock';
import { HouseholdDay } from '../../core/households/household-day';
import { TimeZones } from '../../core/time-zone/time-zones';
import { TimeZoneSheet } from './time-zone-sheet';

const URL = `/api/households/${SHARED_ID}`;

describe('B39 time zone of the household', () => {
  withoutLoadingStates();
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [
        ...provideTestApp(),
        { provide: CLOCK, useValue: () => new Date('2026-12-14T18:00:00Z') },
      ],
    }),
  );
  afterEach(() => {
    http().verify();
    document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove());
  });

  async function open({ language = 'en', device = 'Europe/Vienna', timeZone = '' } = {}) {
    vi.spyOn(TestBed.inject(TimeZones), 'device').mockReturnValue(device);
    const shared = sharedSummary(timeZone ? { timeZone } : {});
    await startSession(
      {},
      withHouseholds(me({}, language as 'de' | 'en'), [privateSummary(), shared], SHARED_ID),
    );
    const opened = await openSheet<HouseholdDetail>(TimeZoneSheet, { household: detailOf(shared) });
    const { sheet, refresh } = opened;
    const list = (label: string) =>
      sheet.querySelector(`[role="radiogroup"][aria-label="${label}"]`);
    return {
      ...opened,
      list,
      places: (label: string) =>
        [...(list(label)?.querySelectorAll('pn-list-row') ?? [])].map((row) => [
          textOf(row.querySelector('label')),
          textOf(row.querySelector('[pnSubtitle]')),
        ]),
      search: async (text: string) => {
        typeInto(sheet, 'time-zone-search', text);
        await refresh();
      },
      pick: async (name: string) => {
        sheet.querySelector<HTMLInputElement>(`input[type="radio"][value="${name}"]`)?.click();
        await refresh();
      },
    };
  }

  it('suggests the own time zone and the one of the device, and lists the own region', async () => {
    const { sheet, list, places } = await open();
    expect(textOf(sheet)).toContain('What is already booked stays.');
    expect(places('Suggestions')).toEqual([
      ['Berlin', 'UTC+1'],
      ['Vienna', 'UTC+1'],
    ]);
    expect(places('Europe')).toContainEqual(['London', 'UTC+0']);
    expect(list('Asia')).toBeNull();
    const checked = [...sheet.querySelectorAll<HTMLInputElement>('input[type="radio"]:checked')];
    expect(checked.map(({ value }) => value)).toEqual(['Europe/Berlin', 'Europe/Berlin']);
    expect(button(sheet, 'Save time zone')?.disabled).toBe(true);
  });

  it('shows another region', async () => {
    const { sheet, list, places, refresh } = await open();
    choose(sheet, 'Region', 'Asia');
    await refresh();
    expect(places('Asia')).toContainEqual(['Tokyo', 'UTC+9']);
    expect(list('Europe')).toBeNull();
  });

  it('finds places in all regions by their German name', async () => {
    const { list, places, search, sheet } = await open({ language: 'de' });
    await search('tokio');
    expect(places('Asien')).toEqual([['Tokio', 'UTC+9']]);
    expect(list('Vorschläge')).toBeNull();
    expect(textOf(sheet.querySelector('[role="status"]'))).toBe('1 Ort gefunden');
    await search('atlantis');
    expect(textOf(sheet.querySelector('pn-empty-state'))).toContain('Kein Ort gefunden');
  });

  it('draws only the first results of a search that finds too many', async () => {
    const { sheet, search } = await open();
    await search('a');
    expect(sheet.querySelectorAll('pn-list-row')).toHaveLength(50);
    expect(textOf(sheet)).toContain('These are the first 50.');
  });

  it('saves the choice, says so, and today follows at once', async () => {
    const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
    const { sheet, ref, search, pick } = await open();
    const day = TestBed.inject(HouseholdDay);
    expect(day.today()).toBe('2026-12-14');
    await search('tokyo');
    await pick('Asia/Tokyo');
    http().expectNone(URL);
    click(sheet, 'Save time zone');
    await settle();
    await answerCsrf();
    const moved = sharedSummary({ timeZone: 'Asia/Tokyo' });
    const request = http().expectOne({ method: 'PATCH', url: URL });
    expect(request.request.body).toEqual({ timeZone: 'Asia/Tokyo' });
    request.flush(detailOf(moved));
    await settle();
    http()
      .expectOne('/api/auth/me')
      .flush(withHouseholds(me({}, 'en'), [privateSummary(), moved], SHARED_ID));
    await settle();
    http().expectOne('/api/households').flush([privateSummary(), moved]);
    expect((await ref.closed)?.timeZone).toBe('Asia/Tokyo');
    expect(toast).toHaveBeenCalledWith('Time zone saved', { tone: 'success' });
    expect(day.today()).toBe('2026-12-15');
  });

  it.each([
    [
      400,
      ErrorCode.VALIDATION_FAILED,
      { errors: { timeZone: field('TIME_ZONE_UNKNOWN') } },
      'FinTrack doesn’t know this time zone. Choose another one.',
    ],
    [500, ErrorCode.INTERNAL_ERROR, {}, 'Not saved'],
  ] as const)('keeps the choice when it was not saved (%i)', async (status, code, more, text) => {
    const { sheet, pick, refresh } = await open();
    await pick('Europe/Vienna');
    click(sheet, 'Save time zone');
    await settle();
    await answerCsrf();
    failWith({ method: 'PATCH', url: URL }, status, code, more);
    await refresh();
    expect(textOf(sheet.querySelector('pn-banner'))).toContain(text);
    expect(sheet.querySelector<HTMLInputElement>('input[value="Europe/Vienna"]')?.checked).toBe(
      true,
    );
    expect(button(sheet, 'Save time zone')?.disabled).toBe(false);
  });

  it('opens with a name that this browser does not know', async () => {
    const { places, sheet } = await open({ timeZone: 'Mars/Olympus_Mons' });
    expect(places('Suggestions')).toEqual([
      ['Vienna', 'UTC+1'],
      ['Berlin', 'UTC+1'],
    ]);
    expect(sheet.querySelector('input[type="radio"]:checked')).toBeNull();
  });
});
