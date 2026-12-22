import { TestBed } from '@angular/core/testing';
import { ErrorCode } from '@fintrack/shared';
import { PnDialog, PnToast } from '@manni2805/pane';
import {
  SHARED_ID,
  answerRefresh,
  detailOf,
  invitationInfo,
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
  focused,
  http,
  me,
  provideTestApp,
  settle,
  startSession,
  textOf,
} from '../../../testing/test-app';
import { InvitationSheet, type InvitationSheetData } from './invitation-sheet';

const LINK = 'https://fintrack.example.test/invitation#token=new';
const INVITATION = invitationInfo();
const URL = `/api/households/${SHARED_ID}/invitations/${INVITATION.id}`;

describe('B21 invitation', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp() }));
  afterEach(() => {
    http().verify();
    document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove());
  });

  async function open(invitation = INVITATION, signupAllowed: boolean | null = true) {
    await startSession(
      {},
      withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()], SHARED_ID),
    );
    const data: InvitationSheetData = {
      household: detailOf(sharedSummary()),
      invitation,
      signupAllowed,
    };
    return openSheet<boolean>(InvitationSheet, data);
  }

  const rows = (sheet: HTMLElement) =>
    [...sheet.querySelectorAll('pn-list-row')].map((r) => [
      textOf(r.querySelector('.pn-row-title')),
      textOf(r.querySelector('.pn-row-value')),
    ]);

  it('shows a link invitation with its details and why the link cannot be shown', async () => {
    const { sheet } = await open();
    expect(textOf(sheet)).toContain('Invitation by link');
    expect(textOf(sheet.querySelector('pn-badge'))).toBe('Open');
    expect(rows(sheet)).toEqual([
      ['Invited by', 'Test User'],
      ['Sent', '10 December'],
      ['Valid until', '17 December'],
      ['Permission', 'View only'],
    ]);
    expect(textOf(sheet)).toContain('Link not retrievable – renew to copy it again.');
    expect(button(sheet, 'Renew link')?.classList).toContain('pn-btn-filled');
    expect(button(sheet, 'Revoke')?.classList).toContain('pn-btn-destructive');
  });

  it('renews a link and shows the new one once', async () => {
    const { sheet, refresh } = await open();
    click(sheet, 'Renew link');
    await answerCsrf();
    http()
      .expectOne({ method: 'POST', url: `${URL}/renew` })
      .flush({ ...INVITATION, link: LINK });
    await refresh();
    expect(sheet.querySelector<HTMLInputElement>('input[name="link"]')?.value).toBe(LINK);
    // The button that had the focus is gone.
    expect(focused()).toBe('link');
  });

  it('says next to the new link that the person needs an account', async () => {
    const { sheet, refresh } = await open(INVITATION, false);
    expect(textOf(sheet)).not.toContain('user account');
    click(sheet, 'Renew link');
    await answerCsrf();
    http()
      .expectOne({ method: 'POST', url: `${URL}/renew` })
      .flush({ ...INVITATION, link: LINK });
    await refresh();
    expect(textOf(sheet)).toContain('The person needs a user account on this FinTrack.');
  });

  it('sends an e-mail invitation again and closes', async () => {
    const { sheet, ref } = await open(
      invitationInfo({ via: 'email', email: 'drei@example.com', status: 'expired' }),
    );
    const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
    expect(textOf(sheet)).toContain('drei@example.com');
    expect(textOf(sheet.querySelector('pn-badge'))).toBe('Expired');
    expect(textOf(sheet)).not.toContain('Link not retrievable');
    click(sheet, 'Send again');
    await answerCsrf();
    http()
      .expectOne({ method: 'POST', url: `${URL}/renew` })
      .flush({ ...INVITATION, via: 'email', email: 'drei@example.com', link: null });
    expect(sheet.querySelector('input[name="link"]')).toBeNull();
    expect(await ref.closed).toBe(true);
    expect(toast).toHaveBeenCalledWith('Invitation sent again', { tone: 'success' });
  });

  it('revokes after a destructive confirmation', async () => {
    const { sheet, ref } = await open();
    const confirm = vi.spyOn(TestBed.inject(PnDialog), 'confirm').mockResolvedValue(true);
    click(sheet, 'Revoke');
    await settle();
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ kind: 'destructive' }));
    await answerCsrf();
    http()
      .expectOne({ method: 'DELETE', url: URL })
      .flush(null, { status: 204, statusText: 'No Content' });
    expect(await ref.closed).toBe(true);
  });

  it('says so when the invitation was accepted or revoked meanwhile (409)', async () => {
    const { sheet, refresh } = await open();
    click(sheet, 'Renew link');
    await answerCsrf();
    failWith({ method: 'POST', url: `${URL}/renew` }, 409, ErrorCode.INVITATION_INVALID);
    await refresh();
    expect(textOf(sheet.querySelector('pn-banner'))).toContain(
      'This invitation is no longer valid.',
    );
  });

  it('closes with a toast when the invitation is gone (404)', async () => {
    const { sheet, ref } = await open();
    const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
    click(sheet, 'Renew link');
    await answerCsrf();
    failWith({ method: 'POST', url: `${URL}/renew` }, 404, ErrorCode.NOT_FOUND);
    await answerRefresh(
      withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()], SHARED_ID),
    );
    expect(await ref.closed).toBe(true);
    expect(toast).toHaveBeenCalledWith('This invitation no longer exists.', { tone: 'warning' });
  });

  it('says the e-mail could not be sent again (503)', async () => {
    const { sheet, refresh } = await open(
      invitationInfo({ via: 'email', email: 'drei@example.com' }),
    );
    click(sheet, 'Send again');
    await answerCsrf();
    failWith({ method: 'POST', url: `${URL}/renew` }, 503, ErrorCode.MAIL_DELIVERY_FAILED);
    await refresh();
    expect(textOf(sheet.querySelector('pn-banner'))).toContain('The invitation couldn’t be sent.');
  });

  it('offline: disables renewing and revoking and names the reason', async () => {
    const offline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { sheet } = await open();
    const line = sheet.querySelector('[pnSheetOffline]');
    for (const label of ['Renew link', 'Revoke']) {
      expect(button(sheet, label)?.disabled).toBe(true);
      expect(button(sheet, label)?.getAttribute('aria-describedby')).toBe(line?.id);
    }
    offline.mockRestore();
  });
});
