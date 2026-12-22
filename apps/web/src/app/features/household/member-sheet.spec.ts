import { TestBed } from '@angular/core/testing';
import { ErrorCode } from '@fintrack/shared';
import { PnDialog, PnToast } from '@manni2805/pane';
import {
  OTHER_ID,
  SHARED_ID,
  USER_ID,
  answerRefresh,
  detailOf,
  memberInfo,
  openSheet,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import {
  answerCsrf,
  button,
  click,
  failWith,
  http,
  me,
  provideTestApp,
  settle,
  startSession,
  textOf,
} from '../../../testing/test-app';
import { MemberSheet, type MemberSheetData } from './member-sheet';

const OTHER = memberInfo({
  userId: OTHER_ID,
  name: 'Zweite Person',
  email: 'zwei@example.com',
  role: 'member',
  canEdit: false,
  joinedAt: '2026-12-03T08:00:00.000Z',
});

describe('B22 member', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp() }));
  afterEach(() => {
    http().verify();
    document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove());
  });

  async function open(member = OTHER) {
    await startSession(
      {},
      withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()], SHARED_ID),
    );
    const data: MemberSheetData = { household: detailOf(sharedSummary()), member };
    return openSheet<boolean>(MemberSheet, data);
  }

  const canEdit = (sheet: HTMLElement) =>
    sheet.querySelector<HTMLButtonElement>('button[role="switch"]');

  it('shows the member with e-mail, joining date and permission', async () => {
    const { sheet } = await open();
    expect(sheet.querySelector('pn-avatar')).not.toBeNull();
    expect(textOf(sheet)).toContain('Zweite Person');
    expect(textOf(sheet)).toContain('zwei@example.com');
    expect(textOf(sheet)).toContain('Member since 3 December');
    expect(canEdit(sheet)?.getAttribute('aria-label')).toBe('Can edit');
    expect(canEdit(sheet)?.getAttribute('aria-checked')).toBe('false');
    expect(button(sheet, 'Make manager')?.classList).toContain('pn-btn-tinted');
    expect(button(sheet, 'Remove member')?.classList).toContain('pn-btn-destructive');
  });

  it('changes "Can edit" at once and stays open', async () => {
    const { sheet, refresh } = await open();
    canEdit(sheet)?.click();
    await answerCsrf();
    const patch = http().expectOne({
      method: 'PATCH',
      url: `/api/households/${SHARED_ID}/members/${OTHER_ID}`,
    });
    expect(patch.request.body).toEqual({ canEdit: true });
    patch.flush({ ...OTHER, canEdit: true });
    await refresh();
    expect(canEdit(sheet)?.getAttribute('aria-checked')).toBe('true');
  });

  it('makes a member a manager and closes', async () => {
    const { sheet, ref } = await open();
    click(sheet, 'Make manager');
    await answerCsrf();
    const patch = http().expectOne({
      method: 'PATCH',
      url: `/api/households/${SHARED_ID}/members/${OTHER_ID}`,
    });
    expect(patch.request.body).toEqual({ role: 'admin' });
    patch.flush({ ...OTHER, role: 'admin' });
    expect(await ref.closed).toBe(true);
  });

  it('offers "Make member" for another manager and no "Can edit" switch', async () => {
    const { sheet } = await open({ ...OTHER, role: 'admin', canEdit: true });
    expect(button(sheet, 'Make member')).toBeDefined();
    expect(button(sheet, 'Make manager')).toBeUndefined();
    expect(canEdit(sheet)).toBeNull();
  });

  it('removes a member after a destructive confirmation', async () => {
    const { sheet, ref } = await open();
    const confirm = vi.spyOn(TestBed.inject(PnDialog), 'confirm').mockResolvedValue(true);
    click(sheet, 'Remove member');
    await settle();
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Remove Zweite Person?',
        text: expect.stringContaining(
          'Their accounts stay in the household without an owner. A tax exemption they share here is no longer shown.',
        ) as string,
        kind: 'destructive',
      }),
    );
    await answerCsrf();
    http()
      .expectOne({ method: 'DELETE', url: `/api/households/${SHARED_ID}/members/${OTHER_ID}` })
      .flush(null, { status: 204, statusText: 'No Content' });
    expect(await ref.closed).toBe(true);
  });

  it('lets the user step down, but says so when they are the last manager', async () => {
    const self = memberInfo({ userId: USER_ID });
    const { sheet, refresh } = await open(self);
    expect(button(sheet, 'Remove member')).toBeUndefined();
    vi.spyOn(TestBed.inject(PnDialog), 'confirm').mockResolvedValue(true);
    click(sheet, 'Make member');
    await settle();
    await answerCsrf();
    failWith(
      { method: 'PATCH', url: `/api/households/${SHARED_ID}/members/${USER_ID}` },
      409,
      ErrorCode.LAST_ADMIN,
    );
    await refresh();
    expect(textOf(sheet.querySelector('pn-banner'))).toContain(
      'Make someone else a manager first.',
    );
  });

  it('moves "Can edit" back and says why when the change fails (403)', async () => {
    const { sheet, refresh } = await open();
    canEdit(sheet)?.click();
    await answerCsrf();
    failWith(
      { method: 'PATCH', url: `/api/households/${SHARED_ID}/members/${OTHER_ID}` },
      403,
      ErrorCode.FORBIDDEN,
    );
    await answerRefresh(
      withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()], SHARED_ID),
    );
    await refresh();
    await refresh();
    expect(canEdit(sheet)?.getAttribute('aria-checked')).toBe('false');
    expect(textOf(sheet.querySelector('pn-banner'))).toContain(
      'You don’t have permission for this in this household.',
    );
  });

  it('closes with a toast when the member is gone (404)', async () => {
    const { sheet, ref } = await open();
    const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
    click(sheet, 'Make manager');
    await answerCsrf();
    failWith(
      { method: 'PATCH', url: `/api/households/${SHARED_ID}/members/${OTHER_ID}` },
      404,
      ErrorCode.NOT_FOUND,
    );
    await answerRefresh(
      withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()], SHARED_ID),
    );
    expect(await ref.closed).toBe(true);
    expect(toast).toHaveBeenCalledWith('Zweite Person is no longer a member of this household.', {
      tone: 'warning',
    });
  });

  it('offline: disables the changes and names the reason', async () => {
    const offline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { sheet } = await open();
    const line = sheet.querySelector('[pnSheetOffline]');
    expect(textOf(line)).toContain('You are offline.');
    for (const label of ['Make manager', 'Remove member']) {
      expect(button(sheet, label)?.disabled).toBe(true);
      expect(button(sheet, label)?.getAttribute('aria-describedby')).toBe(line?.id);
    }
    expect(canEdit(sheet)?.disabled).toBe(true);
    offline.mockRestore();
  });
});
