import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ErrorCode, type SessionInfo } from '@fintrack/shared';
import { PnToast } from '@manni2805/pane';
import { withoutLoadingStates } from '../../../testing/loading-states';
import {
  LEVEL_1,
  answerCsrf,
  button,
  click,
  failWith,
  field,
  focused,
  http,
  me,
  openSignedIn,
  provideTestApp,
  settle,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { ReloginService } from '../../core/auth/relogin.service';
import { SessionService } from '../../core/auth/session.service';

const session = (id: string, current: boolean, lastSeenAt: string): SessionInfo => ({
  publicId: id,
  createdAt: '2026-12-01T08:00:00.000Z',
  lastSeenAt,
  userAgent: current
    ? 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:150.0) Gecko/20100101 Firefox/150.0'
    : 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1',
  current,
});

const OTHER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CURRENT = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

describe('S15 Profile', () => {
  withoutLoadingStates();
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp({ routes }) }));
  afterEach(() => {
    http().verify();
    vi.restoreAllMocks();
    document.body.querySelectorAll('.pn-dialog').forEach((e) => e.remove());
  });

  const sessions = [
    session(OTHER, false, '2026-12-09T18:00:00.000Z'),
    session(CURRENT, true, '2026-12-10T09:00:00.000Z'),
  ];

  it('lists the sessions with the current one first and without its own sign-out', async () => {
    const { root } = await openSignedIn('/profile', sessions);
    expect(root.querySelectorAll(LEVEL_1)).toHaveLength(1);
    const rows = [...root.querySelectorAll('.ft-sessions pn-list-row')];
    expect(rows).toHaveLength(2);
    expect(textOf(rows[0])).toContain('This device');
    expect(textOf(rows[0])).toContain('Firefox on Windows');
    expect(rows[0]?.querySelector('button')).toBeNull();
    expect(textOf(rows[1])).toContain('Safari on iOS');
  });

  it('says when another session was last used, with the day written small', async () => {
    const used = [session(OTHER, false, new Date().toISOString()), sessions[1]!];
    const { root } = await openSignedIn('/profile', used);
    const rows = root.querySelectorAll('.ft-sessions pn-list-row');
    expect(textOf(rows[1])).toContain('Last used today');
  });

  it('ends another session', async () => {
    const { root, refresh } = await openSignedIn('/profile', sessions);
    const end = root.querySelector<HTMLButtonElement>('.ft-sessions pn-list-row button');
    expect(end?.getAttribute('aria-label')).toContain('Safari on iOS');
    end?.click();
    await answerCsrf();
    const request = http().expectOne({ method: 'DELETE', url: `/api/me/sessions/${OTHER}` });
    request.flush(null, { status: 204, statusText: 'No Content' });
    await refresh();
    expect(root.querySelectorAll('.ft-sessions pn-list-row')).toHaveLength(1);
  });

  it('signs out everywhere else', async () => {
    const { root, refresh } = await openSignedIn('/profile', sessions);
    click(root, 'Sign out everywhere else');
    await answerCsrf();
    http().expectOne({ method: 'DELETE', url: '/api/me/sessions' }).flush(null, {
      status: 204,
      statusText: 'No Content',
    });
    await refresh();
    const rows = [...root.querySelectorAll('.ft-sessions pn-list-row')];
    expect(rows).toHaveLength(1);
    expect(textOf(rows[0])).toContain('This device');
    expect(button(root, 'Sign out everywhere else')).toBeUndefined();
  });

  describe.each([
    ['ending a session', `/api/me/sessions/${OTHER}`, '.ft-sessions pn-list-row button'],
    ['signing out everywhere else', '/api/me/sessions', '.ft-page > button.pn-btn-block'],
  ])('%s fails', (_, url, selector) => {
    const request = { method: 'DELETE', url };
    async function start() {
      const { root } = await openSignedIn('/profile', sessions);
      const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
      root.querySelector<HTMLButtonElement>(selector)?.click();
      await answerCsrf();
      return toast;
    }

    it('says why', async () => {
      const toast = await start();
      failWith(request, 500, ErrorCode.INTERNAL_ERROR);
      await settle();
      expect(toast).toHaveBeenCalledWith('Something went wrong. Try again.', { tone: 'danger' });
    });

    it('says nothing after “Discard input”', async () => {
      const toast = await start();
      failWith(request, 401, ErrorCode.UNAUTHENTICATED);
      await settle();
      TestBed.inject(ReloginService).discard();
      await settle();
      expect(toast).not.toHaveBeenCalled();
    });

    it('says nothing when the session ends meanwhile', async () => {
      const toast = await start();
      http().expectOne(request);
      TestBed.inject(SessionService).endLocally();
      await settle();
      expect(toast).not.toHaveBeenCalled();
    });
  });

  it('gives the buttons at the end of the page one size', async () => {
    const { root } = await openSignedIn('/profile', sessions);
    const blocks = [...root.querySelectorAll('.ft-page > button.pn-btn-block')];
    expect(blocks.map(textOf)).toEqual(['Sign out everywhere else', 'Sign out']);
    for (const block of blocks) expect(block.classList).toContain('pn-btn-lg');
  });

  it('saves the name only once it changed', async () => {
    const { root, refresh } = await openSignedIn('/profile', sessions);
    const save = () => button(root, 'Save changes')!;
    expect(save().disabled).toBe(true);
    expect(root.querySelector<HTMLInputElement>('input[name="email"]')?.readOnly).toBe(true);
    typeInto(root, 'name', 'New Name');
    await refresh();
    expect(save().disabled).toBe(false);
    save().click();
    await answerCsrf();
    const request = http().expectOne({ method: 'PATCH', url: '/api/me' });
    expect(request.request.body).toEqual({ name: 'New Name' });
    request.flush(me({ name: 'New Name' }).user);
    await refresh();
    expect(TestBed.inject(SessionService).user()?.name).toBe('New Name');
  });

  it.each([
    [
      'at the name',
      400,
      ErrorCode.VALIDATION_FAILED,
      { errors: { name: field('MAX_LENGTH') } },
      'name',
    ],
    ['above the button', 500, ErrorCode.INTERNAL_ERROR, {}, 'Save changes'],
  ] as const)('moves the focus to an error %s', async (_, status, code, problem, target) => {
    const { root, refresh } = await openSignedIn('/profile', sessions);
    typeInto(root, 'name', 'New Name');
    await refresh();
    click(root, 'Save changes');
    await answerCsrf();
    failWith({ method: 'PATCH', url: '/api/me' }, status, code, problem);
    await refresh();
    expect(focused()).toBe(target);
  });

  it('offline: says so and disables saving and ending sessions (ADR 0014)', async () => {
    const { root, refresh } = await openSignedIn('/profile', sessions);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    typeInto(root, 'name', 'New Name');
    await refresh();
    expect(textOf(root.querySelector('.pn-banner-warning'))).toContain('You are offline');
    expect(button(root, 'Save changes')?.disabled).toBe(true);
    expect(button(root, 'Sign out everywhere else')?.disabled).toBe(true);
    expect(root.querySelector<HTMLButtonElement>('.ft-sessions pn-list-row button')?.disabled).toBe(
      true,
    );
  });

  it('D01: signs out after confirming, clears the session and says so', async () => {
    const { root, refresh } = await openSignedIn('/profile', sessions);
    const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
    const signOut = [...root.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => textOf(b) === 'Sign out' && b.classList.contains('pn-btn-destructive'),
    );
    signOut?.click();
    await refresh();
    const dialog = document.body.querySelector('.pn-dialog');
    expect(textOf(dialog)).toContain('Sign out?');
    expect(textOf(dialog)).toContain('Your data stays saved.');
    const confirm = [...(dialog?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(
      (b) => textOf(b) === 'Sign out',
    );
    confirm?.click();
    await answerCsrf();
    http().expectOne('/api/auth/logout').flush(null, { status: 204, statusText: 'No Content' });
    await refresh();
    expect(TestBed.inject(SessionService).user()).toBeNull();
    expect(toast).toHaveBeenCalledWith('You are signed out', expect.anything());
    expect(TestBed.inject(Router).url).toBe('/welcome');
  });

  it('E5: keeps the typed name over the re-login dialog and saves it after sign-in', async () => {
    const { root, refresh } = await openSignedIn('/profile', sessions);
    typeInto(root, 'name', 'Typed while expired');
    await refresh();
    click(root, 'Save changes');
    await answerCsrf('old');
    failWith({ method: 'PATCH', url: '/api/me' }, 401, ErrorCode.UNAUTHENTICATED);
    await refresh();

    const relogin = TestBed.inject(ReloginService);
    expect(relogin.email()).toBe('user@example.com');
    expect(root.querySelector<HTMLInputElement>('input[name="name"]')?.value).toBe(
      'Typed while expired',
    );

    const signedIn = relogin.signIn('my password 123');
    await settle();
    http().expectOne('/api/auth/login').flush({ status: 'signedIn' });
    await answerCsrf('new');
    http().expectOne('/api/auth/me').flush(me());
    await signedIn;
    await settle();
    const replay = http().expectOne({ method: 'PATCH', url: '/api/me' });
    expect(replay.request.body).toEqual({ name: 'Typed while expired' });
    expect(replay.request.headers.get('X-CSRF-Token')).toBe('new');
    replay.flush(me({ name: 'Typed while expired' }).user);
    await refresh();
    expect(TestBed.inject(SessionService).user()?.name).toBe('Typed while expired');
  });
});
