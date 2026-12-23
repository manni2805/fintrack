import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { type ConfigResponse, ErrorCode, MAIL_DISABLED, type MeUser } from '@fintrack/shared';
import { PnToast } from '@manni2805/pane';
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
  provideTestApp,
  startSession,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { InviteSheet, type InviteSheetData } from './invite-sheet';

const NEEDS_ACCOUNT = 'The person needs a user account on this FinTrack.';
const LINK = 'https://fintrack.example.test/invitation#token=abc';

describe('B20 invite person', () => {
  withoutLoadingStates();
  let writeText: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideTestApp() });
    writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  });
  afterEach(() => {
    http().verify();
    document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove());
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  async function open(
    mailEnabled = false,
    signupAllowed: boolean | null = true,
    { user, config }: { user?: Partial<MeUser>; config?: Partial<ConfigResponse> } = {},
  ) {
    await startSession(
      { mailEnabled, ...config },
      withHouseholds(me(user, 'en'), [privateSummary(), sharedSummary()], SHARED_ID),
    );
    const data: InviteSheetData = { household: detailOf(sharedSummary()), signupAllowed };
    return openSheet<boolean>(InviteSheet, data);
  }

  const canEdit = (sheet: HTMLElement) =>
    sheet.querySelector<HTMLButtonElement>('button[role="switch"]');

  it('without mail invites by link only and says how long it is valid', async () => {
    const { sheet } = await open();
    expect(textOf(sheet)).toContain('To “Wir zwei”. Invitations are valid for 7 days.');
    expect(textOf(sheet)).toContain('Anyone with the link can accept it once.');
    expect(sheet.querySelector('pn-segmented')).toBeNull();
    expect(sheet.querySelector('input[name="email"]')).toBeNull();
    expect(canEdit(sheet)?.getAttribute('aria-label')).toBe('Can edit');
  });

  it('creates a link, shows it once and copies it', async () => {
    const { sheet, refresh } = await open();
    const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
    canEdit(sheet)?.click();
    await refresh();
    click(sheet, 'Create link');
    await answerCsrf();
    const post = http().expectOne({
      method: 'POST',
      url: `/api/households/${SHARED_ID}/invitations`,
    });
    expect(post.request.body).toEqual({ canEdit: true });
    post.flush({ ...invitationInfo({ canEdit: true }), link: LINK });
    await refresh();
    expect(sheet.querySelector<HTMLInputElement>('input[name="link"]')?.value).toBe(LINK);
    // The button that had the focus is gone.
    expect(focused()).toBe('link');
    expect(textOf(sheet)).toContain('It is shown only now.');
    click(sheet, 'Copy link');
    await refresh();
    expect(writeText).toHaveBeenCalledWith(LINK);
    expect(toast).toHaveBeenCalledWith('Link copied', { tone: 'success' });
  });

  it('with mail offers both kinds and sends an e-mail invitation', async () => {
    const { sheet, refresh, ref } = await open(true);
    const segmented = sheet.querySelector('pn-segmented');
    expect(textOf(segmented)).toContain('By email');
    expect(textOf(segmented)).toContain('By link');
    expect(textOf(sheet)).toContain('By email: only this address can accept.');
    typeInto(sheet, 'email', 'drei@example.com');
    await refresh();
    click(sheet, 'Send invitation');
    await answerCsrf();
    const post = http().expectOne({
      method: 'POST',
      url: `/api/households/${SHARED_ID}/invitations`,
    });
    expect(post.request.body).toEqual({ canEdit: false, email: 'drei@example.com' });
    // With mail the link is only mailed: the answer carries none.
    post.flush({ ...invitationInfo({ via: 'email', email: 'drei@example.com' }), link: null });
    expect(await ref.closed).toBe(true);
  });

  describe('a person without an account', () => {
    const byLink = (sheet: HTMLElement) =>
      [...sheet.querySelectorAll<HTMLElement>('pn-segmented button')].find(
        (option) => textOf(option) === 'By link',
      );

    it('says for both ways that the administrator has to invite them first', async () => {
      const { sheet, refresh } = await open(true, false);
      const hint = `${NEEDS_ACCOUNT} If they have none, the administrator has to invite them to FinTrack first.`;
      expect(textOf(sheet)).toContain(hint);
      byLink(sheet)?.click();
      await refresh();
      expect(button(sheet, 'Create link')).toBeDefined();
      expect(textOf(sheet)).toContain(hint);
    });

    it('says it without mail too, and again next to the finished link', async () => {
      const { sheet, refresh } = await open(false, false);
      expect(textOf(sheet).split(NEEDS_ACCOUNT)).toHaveLength(2);
      click(sheet, 'Create link');
      await answerCsrf();
      http()
        .expectOne({ method: 'POST', url: `/api/households/${SHARED_ID}/invitations` })
        .flush({ ...invitationInfo(), link: LINK });
      await refresh();
      expect(sheet.querySelector('input[name="link"]')).not.toBeNull();
      expect(textOf(sheet).split(NEEDS_ACCOUNT)).toHaveLength(2);
    });

    it('leads the administrator to an invitation to FinTrack', async () => {
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      const { sheet, ref } = await open(false, false, { user: { isInstanceAdmin: true } });
      expect(textOf(sheet)).toContain(
        `${NEEDS_ACCOUNT} If they have none, invite them to FinTrack first.`,
      );
      expect(button(sheet, 'Create invitation')?.classList).toContain('pn-btn-plain');
      click(sheet, 'Create invitation');
      expect(await ref.closed).toBeUndefined();
      expect(navigate).toHaveBeenCalledWith('/admin/registration', {
        info: { createInvitation: true },
      });
    });

    it.each([
      ['somebody else', false, false, 'invite'],
      ['the administrator while sign-up is closed', true, false, 'closed'],
      ['the administrator when the household is enough', true, true, 'invite'],
    ] as const)(
      'does not offer it to %s',
      async (_, isInstanceAdmin, signupAllowed, registrationMode) => {
        const { sheet } = await open(false, signupAllowed, {
          user: { isInstanceAdmin },
          config: { registrationMode },
        });
        expect(button(sheet, 'Create invitation')).toBeUndefined();
      },
    );

    it('does not offer it next to the finished link, which would be lost', async () => {
      const { sheet, refresh } = await open(false, false, { user: { isInstanceAdmin: true } });
      click(sheet, 'Create link');
      await answerCsrf();
      http()
        .expectOne({ method: 'POST', url: `/api/households/${SHARED_ID}/invitations` })
        .flush({ ...invitationInfo(), link: LINK });
      await refresh();
      expect(textOf(sheet)).toContain('invite them to FinTrack first.');
      expect(button(sheet, 'Create invitation')).toBeUndefined();
    });

    it.each([false, true])(
      'in closed mode promises no invitation to FinTrack (instance admin: %s)',
      async (isInstanceAdmin) => {
        const { sheet } = await open(false, false, {
          user: { isInstanceAdmin },
          config: { registrationMode: 'closed' },
        });
        expect(textOf(sheet)).toContain(`${NEEDS_ACCOUNT} New ones can’t be created right now.`);
        expect(textOf(sheet)).not.toContain('first');
      },
    );

    it.each([true, null])('says nothing when signupAllowed is %s', async (signupAllowed) => {
      const { sheet } = await open(true, signupAllowed);
      expect(textOf(sheet)).not.toContain('user account');
      expect(button(sheet, 'Send invitation')?.disabled).toBe(false);
    });
  });

  it('shows MAIL_DISABLED at the e-mail field', async () => {
    const { sheet, refresh } = await open(true);
    typeInto(sheet, 'email', 'drei@example.com');
    await refresh();
    click(sheet, 'Send invitation');
    await answerCsrf();
    failWith(
      { method: 'POST', url: `/api/households/${SHARED_ID}/invitations` },
      400,
      ErrorCode.VALIDATION_FAILED,
      { errors: { email: field(MAIL_DISABLED) } },
    );
    await refresh();
    expect(textOf(fieldOf(sheet, 'email'))).toContain(
      'This FinTrack can’t send email. Ask the administrator.',
    );
    expect(focused()).toBe('email');
  });

  it('says the e-mail could not be sent (503) and keeps the input', async () => {
    const { sheet, refresh } = await open(true);
    typeInto(sheet, 'email', 'drei@example.com');
    await refresh();
    click(sheet, 'Send invitation');
    await answerCsrf();
    failWith(
      { method: 'POST', url: `/api/households/${SHARED_ID}/invitations` },
      503,
      ErrorCode.MAIL_DELIVERY_FAILED,
    );
    await refresh();
    expect(textOf(sheet.querySelector('pn-banner'))).toContain(
      'The invitation couldn’t be sent. Nothing was changed',
    );
    expect(sheet.querySelector<HTMLInputElement>('input[name="email"]')?.value).toBe(
      'drei@example.com',
    );
    expect(focused()).toBe('Send invitation');
  });

  it('keeps the input and says "Not saved" when too many invitations were sent', async () => {
    const { sheet, refresh } = await open();
    click(sheet, 'Create link');
    await answerCsrf();
    failWith(
      { method: 'POST', url: `/api/households/${SHARED_ID}/invitations` },
      429,
      ErrorCode.RATE_LIMITED,
      { headers: { 'Retry-After': '120' } },
    );
    await refresh();
    expect(textOf(sheet.querySelector('pn-banner'))).toContain('Try again in 2 minutes.');
    expect(button(sheet, 'Create link')).toBeDefined();
  });

  it('says so above the buttons when the user may not invite (403)', async () => {
    const { sheet, refresh } = await open();
    click(sheet, 'Create link');
    await answerCsrf();
    failWith(
      { method: 'POST', url: `/api/households/${SHARED_ID}/invitations` },
      403,
      ErrorCode.FORBIDDEN,
    );
    await answerRefresh(
      withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()], SHARED_ID),
    );
    await refresh();
    expect(textOf(sheet.querySelector('pn-banner'))).toContain(
      'You don’t have permission for this in this household.',
    );
  });

  it('offline: disables the primary action and names the reason', async () => {
    const offline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { sheet } = await open();
    const line = sheet.querySelector('[pnSheetOffline]');
    expect(button(sheet, 'Create link')?.disabled).toBe(true);
    expect(button(sheet, 'Create link')?.getAttribute('aria-describedby')).toBe(line?.id);
    offline.mockRestore();
  });
});
