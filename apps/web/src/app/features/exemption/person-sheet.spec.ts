import { TestBed } from '@angular/core/testing';
import { ErrorCode, type PersonCreateRequest, type PersonInfo } from '@fintrack/shared';
import { NOW, PERSONS_URL, YEARS_URL, mia } from '../../../testing/exemption';
import { PRIVATE_ID, openSheet } from '../../../testing/households';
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
import { PersonSheet, type PersonSheetData } from './person-sheet';

const POST = { method: 'POST', url: PERSONS_URL };

describe('B32 person sheet', () => {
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
});
