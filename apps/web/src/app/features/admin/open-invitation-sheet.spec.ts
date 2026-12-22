import { TestBed } from '@angular/core/testing';
import { ErrorCode } from '@fintrack/shared';
import { PnToast } from '@manni2805/pane/toast';
import {
  INVITATIONS_URL,
  REGISTRATION_URL,
  adminMe,
  invitation,
  openAdmin,
  refuseAdmin,
  registration,
  sendChange,
  signInAgain,
} from '../../../testing/admin';
import { loadPages } from '../../../testing/load-pages';
import { withoutLoadingStates } from '../../../testing/loading-states';
import {
  LEVEL_1,
  button,
  click,
  failWith,
  focused,
  http,
  provideTestApp,
  textOf,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { CLOCK } from '../../core/clock';
import { provideFinTrackIcons } from '../../core/icons/fintrack-icons';
import { Connectivity } from '../../core/network/connectivity';

const NOW = new Date(2026, 11, 22, 12, 0);
const TIM = invitation();
const WITHDRAW = { method: 'DELETE', url: `${INVITATIONS_URL}/${TIM.id}` };
const READ = { method: 'GET', url: INVITATIONS_URL };

describe('B36 open invitation', () => {
  loadPages(routes, 'admin/registration');
  withoutLoadingStates();

  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [
        provideTestApp({ routes }),
        provideFinTrackIcons(),
        { provide: CLOCK, useValue: () => NOW },
      ],
    }),
  );
  afterEach(() => {
    http().verify();
    vi.restoreAllMocks();
    document.body.querySelectorAll('pn-dialog-host, .pn-sheet').forEach((e) => e.remove());
  });

  const sheet = () => document.body.querySelector<HTMLElement>('.pn-sheet')!;
  const dialog = () => document.body.querySelector<HTMLElement>('.pn-dialog')!;
  const isClosed = () => vi.waitFor(() => expect(sheet()).toBeNull(), { timeout: 2000 });
  const details = () =>
    [...sheet().querySelectorAll('pn-list-row')].map((row) => [
      textOf(row.querySelector('.pn-row-title')),
      textOf(row.querySelector('.pn-row-value')),
    ]);

  const answerPage = (invitations = [TIM]) => {
    http().expectOne({ method: 'GET', url: REGISTRATION_URL }).flush(registration());
    http().expectOne(READ).flush(invitations);
  };

  async function open(current: typeof TIM | (typeof TIM)[] = TIM, language: 'de' | 'en' = 'en') {
    const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
    const page = await openAdmin('/admin/registration', adminMe(language));
    const { root, refresh } = page;
    answerPage([current].flat());
    await refresh();
    const row = root.querySelector<HTMLElement>('.ft-page button.pn-row')!;
    row.focus();
    row.click();
    await refresh();
    /** Presses the button and confirms. */
    const withdraw = async () => {
      click(sheet(), 'Withdraw invitation');
      await refresh();
      click(dialog(), 'Withdraw');
      await refresh();
      await sendChange();
    };
    const title = () => root.querySelector(`ft-page-header :is(${LEVEL_1})`);
    /** The page stands there without the invitation. */
    const expectGone = async () => {
      await refresh();
      answerPage([]);
      await refresh();
      await isClosed();
      expect(textOf(root)).toContain('No open invitations');
      await vi.waitFor(() => expect(document.activeElement).toBe(title()));
    };
    return { ...page, toast, withdraw, expectGone };
  }

  it('shows what the invitation is for, and never its link', async () => {
    await open();
    expect(details()).toEqual([
      ['Note', 'Tim (Fußball)'],
      ['Created', expect.stringMatching(/^20 December, \d\d:30/)],
      ['Valid until', '27 December'],
    ]);
    expect(textOf(sheet())).toContain('FinTrack can’t show the link again.');
    expect(sheet().querySelector('.ft-mfa-key')).toBeNull();
  });

  it('shows the address it is bound to, also without a note', async () => {
    await open(invitation({ note: null, email: 'lena@example.com' }));
    expect(details().slice(0, 2)).toEqual([
      ['Note', 'No note'],
      ['Email', 'lena@example.com'],
    ]);
  });

  it('speaks German', async () => {
    await open(TIM, 'de');
    expect(details().map(([name]) => name)).toEqual(['Notiz', 'Erstellt', 'Gültig bis']);
    expect(button(sheet(), 'Einladung zurückziehen')).toBeDefined();
    expect(textOf(sheet())).not.toContain('widerrufen');
  });

  it('withdraws the invitation after a question', async () => {
    const { withdraw, expectGone, toast } = await open();
    await withdraw();
    http().expectOne(WITHDRAW).flush(null, { status: 204, statusText: 'No Content' });
    await expectGone();
    expect(toast).toHaveBeenCalledWith('Invitation withdrawn', { tone: 'success' });
  });

  it('changes nothing after “Cancel”', async () => {
    const { refresh } = await open();
    click(sheet(), 'Withdraw invitation');
    await refresh();
    expect(textOf(dialog())).toContain('The link stops working.');
    click(dialog(), 'Cancel');
    await refresh();
    await sendChange();
    http().expectNone(WITHDRAW);
    expect(button(sheet(), 'Withdraw invitation')?.disabled).toBe(false);
  });

  it('says that the invitation is gone, and reads the list again', async () => {
    const { withdraw, expectGone, toast } = await open();
    await withdraw();
    failWith(WITHDRAW, 404, ErrorCode.NOT_FOUND);
    await expectGone();
    expect(toast).toHaveBeenCalledWith('This invitation no longer exists.', { tone: 'warning' });
  });

  it('is gone after a lost answer if the list does not have it any more', async () => {
    const { refresh, withdraw, expectGone } = await open();
    await withdraw();
    http().expectOne(WITHDRAW).flush('?', { status: 500, statusText: 'Error' });
    await refresh();
    http().expectOne(READ).flush([]);
    await expectGone();
  });

  it('is not withdrawn after a lost answer if it is still there', async () => {
    const { refresh, withdraw } = await open();
    await withdraw();
    http().expectOne(WITHDRAW).flush('?', { status: 500, statusText: 'Error' });
    await refresh();
    http().expectOne(READ).flush([TIM]);
    await refresh();
    expect(textOf(sheet().querySelector('pn-banner'))).toContain('Not saved');
    http().expectNone(WITHDRAW);
  });

  it('keeps the sheet after a failure, with the focus on the button', async () => {
    const { refresh, withdraw } = await open();
    await withdraw();
    failWith(WITHDRAW, 500, ErrorCode.INTERNAL_ERROR);
    await refresh();
    expect(textOf(sheet().querySelector('pn-banner'))).toContain('Not saved');
    expect(focused()).toBe('Withdraw invitation');
  });

  it('sends nothing again by itself after a new sign-in', async () => {
    const { refresh, withdraw } = await open();
    await withdraw();
    failWith(WITHDRAW, 401, ErrorCode.UNAUTHENTICATED);
    await signInAgain();
    await refresh();
    http().expectNone(WITHDRAW);
    expect(textOf(sheet())).toContain('You’re signed in again, but nothing has been changed yet.');
  });

  describe('when its answer comes after the sheet was closed', () => {
    const LENA = invitation({ id: 'lena', note: 'Lena' });

    /** Withdraws Tim's invitation, closes the sheet and opens another one, if there is one. */
    async function leave(next?: typeof TIM) {
      const page = await open(next && next !== TIM ? [TIM, next] : [TIM]);
      await page.withdraw();
      sheet().querySelector<HTMLElement>('button[aria-label="Close"]')!.click();
      await page.refresh();
      await isClosed();
      if (next) {
        [...page.root.querySelectorAll<HTMLElement>('.ft-page button.pn-row')].at(-1)!.click();
        await page.refresh();
        expect(details()[0]).toEqual(['Note', next.note]);
      }
      return page;
    }
    const NOT_SAVED = ['Not saved: Something went wrong. Try again.', { tone: 'danger' }];

    it('says that it worked and leaves the sheet of another invitation open', async () => {
      const { refresh, toast } = await leave(LENA);
      http().expectOne(WITHDRAW).flush(null, { status: 204, statusText: 'No Content' });
      await refresh();
      answerPage([LENA]);
      await refresh();
      expect(toast).toHaveBeenCalledWith('Invitation withdrawn', { tone: 'success' });
      // Longer than the exit motion of a sheet.
      await new Promise((resolve) => setTimeout(resolve, 600));
      expect(details()[0]).toEqual(['Note', 'Lena']);
    });

    it('says that it failed, but not in the sheet of another invitation', async () => {
      const { refresh, toast } = await leave(LENA);
      failWith(WITHDRAW, 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      expect(toast).toHaveBeenCalledExactlyOnceWith(...NOT_SAVED);
      expect(sheet().querySelector('.pn-banner-danger')).toBeNull();
    });

    it('says that it failed without any sheet', async () => {
      const { refresh, toast } = await leave();
      failWith(WITHDRAW, 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      expect(toast).toHaveBeenCalledExactlyOnceWith(...NOT_SAVED);
    });

    it('shows the failure in the sheet of the same invitation, opened again', async () => {
      const { refresh, toast } = await leave(TIM);
      failWith(WITHDRAW, 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      expect(textOf(sheet().querySelector('.pn-banner-danger'))).toContain('Not saved');
      expect(toast).not.toHaveBeenCalled();
    });
  });

  it('goes with the page when the role is gone', async () => {
    const { root, refresh, withdraw, toast } = await open();
    await withdraw();
    await refuseAdmin(WITHDRAW, refresh);
    expect(toast).not.toHaveBeenCalled();
    expect(textOf(root)).toContain('No access');
    await isClosed();
  });

  it('cannot be withdrawn offline', async () => {
    const { refresh } = await open();
    TestBed.inject(Connectivity).lost();
    await refresh();
    const action = button(sheet(), 'Withdraw invitation');
    expect(action?.disabled).toBe(true);
    expect(sheet().querySelector(`#${action?.getAttribute('aria-describedby')}`)).not.toBeNull();
  });
});
