import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ErrorCode, type MeResponse } from '@fintrack/shared';
import { loadPages } from '../../../testing/load-pages';
import { withoutLoadingStates } from '../../../testing/loading-states';
import {
  answerCsrf,
  blur,
  button,
  click,
  failWith,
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
import { UnsavedInput } from '../../core/routing/unsaved-input';
import { AccountDeletion } from './account-deletion';
import { SAVE_WAIT } from './profile-page';

const PATCH = { method: 'PATCH', url: '/api/me' };
const OTHER = me({ id: '33333333-3333-4333-8333-333333333333', email: 'other@example.com' }, 'en');

describe('S15 asks before a changed name is lost', () => {
  loadPages(routes, 'more', 'profile', 'notifications', 'accounts', 'welcome', 'login');
  withoutLoadingStates();
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp({ routes }) }));
  afterEach(() => http().verify());

  const router = () => TestBed.inject(Router);
  const session = () => TestBed.inject(SessionService);
  const dialogs = () => [
    ...document.querySelectorAll<HTMLElement>('.pn-layer:not([inert]) [role="alertdialog"]'),
  ];
  const question = () => dialogs().find((dialog) => textOf(dialog).startsWith('Discard changes?'));
  const nameOf = (root: ParentNode) =>
    root.querySelector<HTMLInputElement>('input[name="name"]')?.value;

  /** Opens the profile from "More", as on the phone, and types a name. */
  async function open(name: string | null = 'New Name', user: MeResponse = me({}, 'en')) {
    const { harness, root } = await openSignedIn('/more', null, user);
    // Without waiting until the app is stable, which it is not while the router waits for the answer.
    const refresh = async () => {
      await settle();
      harness.detectChanges();
    };
    const page = { root, refresh };
    void router().navigateByUrl('/profile');
    await vi.waitFor(() => http().expectOne('/api/me/sessions').flush([]));
    http()
      .expectOne('/api/me/mfa')
      .flush({ enabled: false, enabledAt: null, recoveryCodesLeft: 0, policy: 'optional' });
    await page.refresh();
    if (name !== null) typeInto(page.root, 'name', name);
    await page.refresh();
    const asks = async () => {
      await vi.waitFor(async () => {
        await page.refresh();
        expect(question()).toBeDefined();
      });
      return question()!;
    };
    /** The page `url` opens, and nothing has asked on the way. */
    const leavesTo = async (url: string) => {
      await vi.waitFor(async () => {
        await page.refresh();
        expect(dialogs()).toHaveLength(0);
        expect(router().url).toBe(url);
      });
    };
    const answer = async (label: string) => {
      click(await asks(), label);
      await page.refresh();
      expect(question()).toBeUndefined();
    };
    return { ...page, asks, answer, leavesTo };
  }

  const back = () => TestBed.inject(Location).back();
  const press = (root: ParentNode, selector: string) =>
    root.querySelector<HTMLElement>(selector)!.click();

  describe.each<[string, (root: HTMLElement) => void, string]>([
    ['Back', (root) => press(root, 'ft-page-header button[aria-label="Back"]'), '/more'],
    ['the Back of the browser', back, '/more'],
    ['the bell', (root) => press(root, 'ft-notification-bell button'), '/notifications'],
    ['the tab bar', (root) => click(root, 'More'), '/more'],
  ])('with %s', (_, leave, url) => {
    it('stays with the input and the address, and asks again the next time', async () => {
      const { root, answer } = await open();
      for (let times = 0; times < 2; times++) {
        leave(root);
        await answer('Keep editing');
        await vi.waitFor(() => expect(TestBed.inject(Location).path()).toBe('/profile'));
        expect(router().url).toBe('/profile');
        expect(nameOf(root)).toBe('New Name');
      }
      expect(TestBed.inject(UnsavedInput).any()).toBe(true);
    });

    it('leaves with “Discard”', async () => {
      const { root, answer, leavesTo } = await open();
      leave(root);
      await answer('Discard');
      await leavesTo(url);
      expect(session().user()?.name).toBe('Test User');
      http().match('/api/notifications');
    });
  });

  it('says what is lost, with the safe choice first and focused', async () => {
    const { asks } = await open();
    back();
    const dialog = await asks();
    expect(textOf(dialog.querySelector('.pn-dialog-text'))).toBe('Your new name isn’t saved yet.');
    expect([...dialog.querySelectorAll('button')].map(textOf)).toEqual(['Keep editing', 'Discard']);
    expect(focused()).toBe('Keep editing');
  });

  it('asks in German', async () => {
    const { refresh } = await open('Neuer Name', me({}, 'de'));
    back();
    await vi.waitFor(async () => {
      await refresh();
      expect(textOf(dialogs()[0])).toBe(
        'Änderungen verwerfen?Dein neuer Name ist noch nicht gespeichert. Weiter bearbeiten Verwerfen',
      );
    });
  });

  it.each([
    ['Escape', () => document.activeElement!.dispatchEvent(escape())],
    ['a tap outside', () => press(document, '.pn-layer-scrim')],
  ])('%s does not discard the input', async (_, act) => {
    const { root, asks, refresh } = await open();
    back();
    await asks();
    act();
    await refresh();
    expect(router().url).toBe('/profile');
    expect(nameOf(root)).toBe('New Name');
  });
  const escape = () => new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });

  it.each([
    ['on the control that was used', false, 'Notifications'],
    ['in the name, if it was nowhere', true, 'name'],
  ])('puts the focus back %s', async (_, lost, target) => {
    const { root, answer } = await open();
    const bell = root.querySelector<HTMLElement>('ft-notification-bell button')!;
    bell.focus();
    if (lost) blur();
    bell.click();
    await answer('Keep editing');
    await vi.waitFor(() => expect(focused()).toBe(target));
  });

  it.each([
    ['is as before', null],
    ['was changed back', 'Test User'],
    ['only has more spaces', '  Test User '],
  ])('does not ask when the name %s', async (_, name) => {
    const { root, refresh, leavesTo } = await open('Something else');
    typeInto(root, 'name', name ?? 'Test User');
    await refresh();
    back();
    await leavesTo('/more');
  });

  it('does not ask about a page on which nothing was typed', async () => {
    const { leavesTo } = await open(null);
    back();
    await leavesTo('/more');
  });

  it('asks once although the way leads on from a page that sends signed-in users away', async () => {
    const { answer, leavesTo } = await open();
    void router().navigateByUrl('/login');
    await answer('Discard');
    await leavesTo('/');
  });

  it('has one question however often the user tries to leave', async () => {
    const { root, asks, answer } = await open();
    back();
    await asks();
    void router().navigateByUrl('/accounts');
    await settle();
    expect(dialogs()).toHaveLength(1);
    await answer('Keep editing');
    await settle();
    expect(router().url).toBe('/profile');
    expect(nameOf(root)).toBe('New Name');
  });

  it('asks offline too, where the name cannot be saved', async () => {
    const { asks } = await open();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    back();
    await asks();
  });

  describe('while the name is being saved', () => {
    async function save() {
      const page = await open();
      click(page.root, 'Save changes');
      await answerCsrf();
      const request = http().expectOne(PATCH);
      return { ...page, succeed: () => request.flush(me({ name: 'New Name' }).user), request };
    }

    it('waits for the answer and leaves once it is saved', async () => {
      const { succeed, refresh, leavesTo } = await save();
      back();
      await refresh();
      expect(dialogs()).toHaveLength(0);
      expect(router().url).toBe('/profile');
      succeed();
      await leavesTo('/more');
      expect(session().user()?.name).toBe('New Name');
    });

    it('asks when saving fails', async () => {
      const { request, refresh, asks, answer, root } = await save();
      back();
      await refresh();
      request.flush(null, { status: 500, statusText: 'Error' });
      await asks();
      await answer('Keep editing');
      expect(textOf(root.querySelector('.pn-banner-danger'))).toContain('Not saved');
      expect(nameOf(root)).toBe('New Name');
    });

    it('does not ask after it was saved', async () => {
      const { succeed, refresh, leavesTo } = await save();
      succeed();
      await refresh();
      back();
      await leavesTo('/more');
    });

    describe('and the answer takes long', () => {
      beforeEach(() => vi.spyOn(SAVE_WAIT, 'ms', 'get').mockReturnValue(1));

      it('asks, and leaves by itself if the name is saved after all', async () => {
        const { succeed, asks, leavesTo } = await save();
        back();
        await asks();
        succeed();
        await leavesTo('/more');
      });

      it('keeps the focus in the question when saving fails', async () => {
        const { request, refresh, asks } = await save();
        back();
        await asks();
        request.flush(null, { status: 500, statusText: 'Error' });
        await refresh();
        expect(question()!.contains(document.activeElement)).toBe(true);
      });
    });
  });

  describe('signing out (D01)', () => {
    async function signOut() {
      const page = await open();
      press(page.root, '.ft-page > button.pn-btn-destructive');
      await page.refresh();
      click(dialogs()[0]!, 'Sign out');
      await answerCsrf();
      return { ...page, request: http().expectOne('/api/auth/logout') };
    }

    it('asks nothing else once it is confirmed', async () => {
      const { request, leavesTo } = await signOut();
      request.flush(null, { status: 204, statusText: 'No Content' });
      await leavesTo('/welcome');
    });

    it('does not ask either when the user leaves before the answer', async () => {
      const { request, leavesTo } = await signOut();
      back();
      await leavesTo('/more');
      request.flush(null, { status: 204, statusText: 'No Content' });
      await leavesTo('/welcome');
    });

    it('asks again if the user is still signed in because it failed', async () => {
      const { request, refresh, asks, root } = await signOut();
      request.flush(null, { status: 500, statusText: 'Error' });
      await refresh();
      expect(nameOf(root)).toBe('New Name');
      back();
      await asks();
    });
  });

  it('does not ask after the user account was deleted', async () => {
    const { leavesTo } = await open();
    void TestBed.inject(AccountDeletion).delete({ currentPassword: 'my password 123' });
    await answerCsrf();
    http()
      .expectOne('/api/auth/account/deletion')
      .flush(null, { status: 204, statusText: 'No Content' });
    await leavesTo('/login');
  });

  describe('the session has expired (D02)', () => {
    const relogin = () => TestBed.inject(ReloginService);
    async function expire(page: Awaited<ReturnType<typeof open>>) {
      click(page.root, 'Save changes');
      await answerCsrf('old');
      failWith(PATCH, 401, ErrorCode.UNAUTHENTICATED);
      await page.refresh();
      expect(relogin().open()).toBe(true);
    }
    async function signIn(user: MeResponse) {
      const signedIn = relogin().signIn('my password 123');
      await settle();
      http().expectOne('/api/auth/login').flush({ status: 'signedIn' });
      await answerCsrf('new');
      http().expectOne('/api/auth/me').flush(user);
      await signedIn;
    }

    it('stays without a second question: D02 keeps the input or discards it', async () => {
      const page = await open();
      await expire(page);
      await expect(router().navigateByUrl('/more')).resolves.toBe(false);
      expect(dialogs()).toHaveLength(0);
      expect(nameOf(page.root)).toBe('New Name');
      relogin().discard();
      await page.leavesTo('/login');
    });

    it('does not ask when somebody else has signed in', async () => {
      const page = await open();
      await expire(page);
      await signIn(OTHER);
      await page.leavesTo('/');
    });

    it('takes back a question that is open when the session ends', async () => {
      const page = await open();
      back();
      await page.asks();
      session().endLocally();
      void router().navigateByUrl('/login');
      await page.leavesTo('/login');
    });
  });

  it('leaves the button “Save changes” as it was', async () => {
    const { root, answer } = await open();
    back();
    await answer('Keep editing');
    expect(button(root, 'Save changes')?.disabled).toBe(false);
  });
});
