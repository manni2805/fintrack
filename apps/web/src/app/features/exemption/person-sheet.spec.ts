import { TestBed } from '@angular/core/testing';
import { ErrorCode, type PersonCreateRequest, type PersonInfo } from '@fintrack/shared';
import { PnDialog } from '@manni2805/pane/dialog';
import {
  NOW,
  PERSONS_URL,
  YEARS_URL,
  alex,
  mia,
  yearInfo,
  yearUrl,
} from '../../../testing/exemption';
import { PRIVATE_ID, answerRefresh, openSheet } from '../../../testing/households';
import { withoutLoadingStates } from '../../../testing/loading-states';
import {
  answerCsrf,
  button,
  click,
  failWith,
  field,
  fieldOf,
  focused,
  http,
  me,
  problem,
  provideTestApp,
  settle,
  startSession,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { SessionService } from '../../core/auth/session.service';
import { CLOCK } from '../../core/clock';
import { ExemptionService } from '../../core/exemption/exemption.service';
import { PersonSheet, type PersonSheetData } from './person-sheet';

const POST = { method: 'POST', url: PERSONS_URL };

describe('B32 person sheet', () => {
  withoutLoadingStates();
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [...provideTestApp(), { provide: CLOCK, useValue: () => NOW }],
    }),
  );
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
    document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove());
  });

  async function open(data: PersonSheetData) {
    await startSession({}, me({}, 'en'));
    return openSheet<PersonInfo | 'deleted' | 'gone'>(PersonSheet, data);
  }

  describe('adding a person', () => {
    const add = () => open({ householdId: PRIVATE_ID });
    const sent = () => {
      const request = http().expectOne(POST);
      return { request, body: request.request.body as PersonCreateRequest };
    };

    it('says for whom it is and needs a name', async () => {
      const { sheet, refresh } = await add();
      expect(textOf(fieldOf(sheet, 'name'))).toContain(
        'someone without their own FinTrack account',
      );
      typeInto(sheet, 'name', '   ');
      click(sheet, 'Add person');
      await refresh();
      expect(textOf(fieldOf(sheet, 'name'))).toContain('Fill in this field.');
      expect(focused()).toBe('name');
      http().expectNone(POST);
    });

    it('sends the trimmed name and closes with the person', async () => {
      const { sheet, ref, refresh } = await add();
      typeInto(sheet, 'name', '  Mia ');
      click(sheet, 'Add person');
      await answerCsrf();
      const { request, body } = sent();
      expect(body).toEqual({ id: expect.stringMatching(/^[0-9a-f-]{36}$/) as string, name: 'Mia' });
      request.flush(mia);
      await refresh();
      await expect(ref.closed).resolves.toEqual(mia);
    });

    it('sends the same id again after a lost answer', async () => {
      const { sheet, refresh } = await add();
      typeInto(sheet, 'name', 'Mia');
      click(sheet, 'Add person');
      await answerCsrf();
      const first = sent();
      first.request.error(new ProgressEvent('error'));
      await refresh();
      expect(textOf(sheet.querySelector('pn-banner'))).toContain('Not saved');
      expect(focused()).not.toBe('nothing');
      click(sheet, 'Add person');
      await settle();
      expect(sent().body.id).toBe(first.body.id);
    });

    it('takes a new id when the server refuses the time in it', async () => {
      const { sheet, refresh } = await add();
      typeInto(sheet, 'name', 'Mia');
      click(sheet, 'Add person');
      await answerCsrf();
      const first = sent();
      first.request.flush(
        problem(400, ErrorCode.VALIDATION_FAILED, { id: field('CLIENT_ID_OUT_OF_WINDOW') }),
        { status: 400, statusText: 'Bad Request' },
      );
      await refresh();
      click(sheet, 'Add person');
      await settle();
      expect(sent().body.id).not.toBe(first.body.id);
    });

    it('says how many persons are possible', async () => {
      const { sheet, refresh } = await add();
      typeInto(sheet, 'name', 'Mia');
      click(sheet, 'Add person');
      await answerCsrf();
      sent().request.flush(
        { ...problem(409, ErrorCode.PERSONS_LIMIT_REACHED), params: { limit: 20 } },
        { status: 409, statusText: 'Conflict' },
      );
      await refresh();
      expect(textOf(sheet.querySelector('pn-banner'))).toContain('at most 20 people');
    });

    it('reads the lists again when the person may already be saved', async () => {
      const { sheet, refresh } = await add();
      typeInto(sheet, 'name', 'Mia');
      click(sheet, 'Add person');
      await answerCsrf();
      failWith(POST, 409, ErrorCode.ID_CONFLICT);
      await refresh();
      expect(textOf(sheet.querySelector('pn-banner'))).toContain('may already be saved');
      http().expectOne(PERSONS_URL).flush([mia]);
      http().expectOne(YEARS_URL).flush([]);
    });

    it('cannot be sent offline and says why', async () => {
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      const { sheet } = await add();
      const submit = button(sheet, 'Add person');
      expect(submit?.disabled).toBe(true);
      const hint = sheet.querySelector(`#${submit?.getAttribute('aria-describedby') ?? 'none'}`);
      expect(textOf(hint)).toContain('You are offline');
    });

    it('closes when the session ends', async () => {
      const { ref } = await add();
      TestBed.inject(SessionService).endLocally();
      await expect(ref.closed).resolves.toBeUndefined();
    });
  });

  describe('editing a person', () => {
    const ONE = `/api/persons/${mia.id}`;
    const PATCH = { method: 'PATCH', url: ONE };
    const DELETE = { method: 'DELETE', url: ONE };
    const hintOf = (sheet: HTMLElement, control: HTMLElement | undefined) =>
      textOf(sheet.querySelector(`#${control?.getAttribute('aria-describedby') ?? 'none'}`));

    const withOrder = (taxYear: number, persons: PersonInfo[]) =>
      yearInfo(taxYear, persons, { orderCount: 1, distributedCents: 50_000 });

    async function edit({ years = [yearInfo(2026)], confirmed = true } = {}) {
      const confirm = vi.spyOn(TestBed.inject(PnDialog), 'confirm').mockResolvedValue(confirmed);
      const opened = await open({ person: mia });
      void TestBed.inject(ExemptionService).load();
      http().expectOne(PERSONS_URL).flush([alex, mia]);
      http().expectOne(YEARS_URL).flush(years);
      await opened.refresh();
      return { ...opened, confirm };
    }

    it('saves a new name, and only a new one', async () => {
      const { sheet, ref, refresh } = await edit();
      expect(button(sheet, 'Save changes')?.disabled).toBe(true);
      typeInto(sheet, 'name', ' Mia Lou ');
      await refresh();
      click(sheet, 'Save changes');
      await answerCsrf();
      const request = http().expectOne(PATCH);
      expect(request.request.body).toEqual({ name: 'Mia Lou' });
      request.flush({ ...mia, name: 'Mia Lou' });
      await refresh();
      await expect(ref.closed).resolves.toMatchObject({ name: 'Mia Lou' });
    });

    it('can send the old name after a lost answer', async () => {
      const { sheet, refresh } = await edit();
      typeInto(sheet, 'name', 'Mia Lou');
      await refresh();
      click(sheet, 'Save changes');
      await answerCsrf();
      http().expectOne(PATCH).error(new ProgressEvent('error'));
      await refresh();
      // The new name may be stored, so going back to the old one is a change as well.
      typeInto(sheet, 'name', 'Mia');
      await refresh();
      click(sheet, 'Save changes');
      await settle();
      expect(http().expectOne(PATCH).request.body).toEqual({ name: 'Mia' });
    });

    it('asks and deletes a person without a year', async () => {
      const { sheet, ref, refresh, confirm } = await edit();
      click(sheet, 'Delete person');
      await answerCsrf();
      expect(confirm).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Delete “Mia”?', kind: 'destructive' }),
      );
      http().expectOne(DELETE).flush(null, { status: 204, statusText: 'No Content' });
      await refresh();
      await expect(ref.closed).resolves.toBe('deleted');
    });

    it('deletes nothing on Cancel', async () => {
      const { sheet, refresh } = await edit({ confirmed: false });
      click(sheet, 'Delete person');
      await refresh();
      http().expectNone(DELETE);
    });

    it.each([
      ['alone', [mia]],
      ['in a couple', [alex, mia]],
    ])('cannot delete a person with orders %s, and says why', async (_, holder) => {
      const { sheet } = await edit({ years: [yearInfo(2026, [mia]), withOrder(2025, holder)] });
      const remove = button(sheet, 'Delete person');
      expect(remove?.disabled).toBe(true);
      expect(hintOf(sheet, remove)).toBe('Mia has exemption orders and can’t be deleted.');
    });

    it('cannot delete before the years are known', async () => {
      const { sheet } = await open({ person: mia });
      expect(button(sheet, 'Delete person')?.disabled).toBe(true);
    });

    describe('with years without orders', () => {
      const alone = yearInfo(2026, [mia]);
      const joint = yearInfo(2025, [alex, mia]);
      const year = (id: string) => ({ method: 'DELETE', url: yearUrl(id) });
      const GONE = { status: 204, statusText: 'No Content' };

      it('deletes the years first, also one that is gone already', async () => {
        const { sheet, ref, refresh, confirm } = await edit({ years: [alone, joint] });
        click(sheet, 'Delete person');
        await answerCsrf();
        expect(confirm.mock.calls[0]?.[0].text).toContain('The joint assessment for 2025');
        http().expectNone(DELETE);
        http().expectOne(year(alone.id)).flush(null, GONE);
        await settle();
        failWith(year(joint.id), 404, ErrorCode.NOT_FOUND);
        await settle();
        http().expectOne(DELETE).flush(null, GONE);
        await refresh();
        await expect(ref.closed).resolves.toBe('deleted');
      });

      it('says nothing about a joint assessment without one', async () => {
        const { sheet, refresh, confirm } = await edit({ years: [alone], confirmed: false });
        click(sheet, 'Delete person');
        await refresh();
        expect(confirm.mock.calls[0]?.[0].text).not.toContain('joint');
      });

      it('goes on after a lost answer', async () => {
        const { sheet, refresh } = await edit({ years: [alone] });
        click(sheet, 'Delete person');
        await answerCsrf();
        http().expectOne(year(alone.id)).flush(null, GONE);
        await settle();
        http().expectOne(DELETE).error(new ProgressEvent('error'));
        await refresh();
        click(sheet, 'Delete person');
        await settle();
        http().expectOne(DELETE);
      });
    });

    it.each([
      ['orders', withOrder(2026, [mia]), true, 'name'],
      ['an empty year', yearInfo(2026, [mia]), false, 'Delete person'],
    ])(
      'reads again and says so when the person got %s meanwhile',
      async (_, year, blocked, focus) => {
        const { sheet, refresh } = await edit();
        const remove = button(sheet, 'Delete person');
        remove?.focus();
        remove?.click();
        await answerCsrf();
        failWith(DELETE, 409, ErrorCode.PERSON_HAS_HOLDERS);
        await settle();
        http().expectOne(PERSONS_URL).flush([alex, mia]);
        http().expectOne(YEARS_URL).flush([year]);
        await refresh();
        expect(textOf(sheet.querySelector('pn-banner'))).toContain('has changed meanwhile');
        expect(button(sheet, 'Delete person')?.disabled).toBe(blocked);
        expect(focused()).toBe(focus);
      },
    );

    it('closes when the person is gone', async () => {
      const { sheet, ref, refresh } = await edit();
      click(sheet, 'Delete person');
      await answerCsrf();
      failWith(DELETE, 404, ErrorCode.NOT_FOUND);
      await answerRefresh(me({}, 'en'));
      await refresh();
      await expect(ref.closed).resolves.toBe('gone');
    });
  });
});
