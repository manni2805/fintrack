import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import type {
  ConfigResponse,
  HouseholdMembership,
  LoginRequest,
  MeResponse,
  MeUser,
  MfaCodeRequest,
  PasswordChangeRequest,
  PasswordForgotRequest,
  PasswordResetRequest,
  PreferencesResponse,
  RegisterRequest,
  SetupRequest,
  SignInResponse,
  SignInStatus,
} from '@fintrack/shared';
import { ErrorCode } from '@fintrack/shared/error-code';
import { type Observable, Subject, firstValueFrom, timeout } from 'rxjs';
import { LanguageService } from '../../i18n/language.service';
import { ApiError, isUnanswered, toApiError } from '../api/api-error';
import { SKIP_RELOGIN } from '../api/skip-relogin';
import { CsrfService } from '../api/csrf.service';
import { Connectivity } from '../network/connectivity';
import { readAgain } from '../network/read-again';
import { OfflineCache, type StoredSession } from '../offline/offline-cache';
import { PushBrowser } from '../push/push-browser';
import { ThemeService } from '../theme/theme.service';

/** The page a signed-in user starts on: S01 Overview. */
export const HOME_URL = '/';

/** What a sign-in still needs after the right password (ADR 0024). */
export type PendingStep = Exclude<SignInStatus, 'signedIn'>;

/**
 * Why the user is on A03 again: the pending sign-in expired, the second factor was set up elsewhere
 * meanwhile, this FinTrack requires one since the last sign-in (D02), the administrator has
 * deactivated the account (D02), or the account was deleted (B26), as far as a lost answer lets the
 * app know.
 */
export type SignInNote =
  'expired' | 'alreadySetUp' | 'required' | 'deactivated' | 'deleted' | 'maybeDeleted';

/** What sign-up and setup send besides the language, which the service adds. */
export type AccountInput = Omit<SetupRequest, 'language'>;

/** How long the check after a lost connection waits for an answer. */
const CONFIRM_MS = 8_000;

const noRelogin = () => ({ context: new HttpContext().set(SKIP_RELOGIN, true) });

/**
 * The session as the web app knows it: the instance configuration of `GET /api/config`, the
 * signed-in user of `GET /api/auth/me` and the steps that change them (setup, sign-up, sign-in,
 * password change and reset, sign-out). The session itself is the `HttpOnly` cookie, which the app
 * never sees; this service only keeps what the API said about it, in memory.
 *
 * Every step that replaces the session (setup, sign-up, sign-in, password change) fetches the new
 * CSRF token before it resolves. A signed-in user's language and appearance come from the account:
 * the language for this session only, the appearance also into the device cache (ADR 0003).
 *
 * With a second factor (ADR 0024) the right password is not a session yet: `pendingStep` says what
 * is missing (A06 a code, A07 the set-up). It is kept in memory only, so a reload leads to A03; the
 * server ends the pending sign-in by itself after 10 minutes.
 *
 * Without an answer from FinTrack the app starts with the user whose session was confirmed last on
 * this device, if their data is still there (`OfflineCache`, ADR 0028); `confirm()` asks the server
 * about them as soon as it answers.
 */
@Injectable({ providedIn: 'root' })
export class SessionService {
  private readonly http = inject(HttpClient);
  private readonly csrf = inject(CsrfService);
  private readonly language = inject(LanguageService);
  private readonly theme = inject(ThemeService);
  private readonly offlineCache = inject(OfflineCache);
  private readonly connectivity = inject(Connectivity);
  private readonly push = inject(PushBrowser);
  private readonly endedSubject = new Subject<void>();
  private started: Promise<void> | null = null;

  /** The configuration has changed, but could not be read yet. */
  private configStale = false;
  private readonly configState = signal<ConfigResponse | null>(null);
  private readonly meState = signal<MeResponse | null>(null);
  private readonly unavailableState = signal(false);
  private readonly pendingState = signal<PendingStep | null>(null);
  private readonly begunState = signal(0);
  /** The code was right and is used up, but the new session could not be read yet. */
  private codeAccepted = false;
  /** The address of the pending sign-in, and the one that waits for A03. In memory only. */
  private pendingEmail: string | null = null;
  private emailForSignIn: string | null = null;
  private note: SignInNote | null = null;
  /** The user comes from the device: the server has not confirmed the session since the start. */
  private fromDevice = false;

  /** `GET /api/config`; `null` until loaded. */
  readonly config = this.configState.asReadonly();
  /** The signed-in user with preferences and households, or `null`. */
  readonly me = this.meState.asReadonly();
  readonly user = computed(() => this.meState()?.user ?? null);
  /** The API could not be reached at start. */
  readonly unavailable = this.unavailableState.asReadonly();
  /** The step that is missing to finish the sign-in; `null` when none is waiting. */
  readonly pendingStep = this.pendingState.asReadonly();
  /**
   * Emits when the signed-in user's session ends here or another user takes over (sign-out, the
   * re-login dialog discarded or a different user signed in): open sheets close and drop their
   * input (E5).
   */
  readonly ended: Observable<void> = this.endedSubject.asObservable();
  /**
   * Counts the sessions that began here with an answer of the server: a start of the app, a sign-in
   * (also in D02, for the same user), another user, and a user from the device once confirmed. What
   * ends with a session on the server has to be set up again then (Web Push, ADR 0031).
   */
  readonly begun = this.begunState.asReadonly();

  constructor() {
    readAgain(() => {
      if (this.configStale) void this.refreshConfig();
    });
  }

  /** Loads configuration and user once; the route guards wait for it. */
  start(): Promise<void> {
    this.started ??= this.load();
    return this.started;
  }

  /**
   * S33 has changed the configuration. Without an answer the app keeps what it knew, and reads again
   * once FinTrack is back.
   */
  async refreshConfig(): Promise<void> {
    try {
      this.configState.set(await firstValueFrom(this.http.get<ConfigResponse>('/api/config')));
      this.configStale = false;
    } catch {
      this.configStale = true;
    }
  }

  /** Tries again after the API was unavailable. */
  restart(): Promise<void> {
    this.started = null;
    this.unavailableState.set(false);
    return this.start();
  }

  /**
   * A00: creates the instance admin and signs it in; the active language goes to the account.
   * `created` is called as soon as the account exists, whether or not its session can be read then.
   */
  async setUp(input: AccountInput, created: () => void = () => undefined): Promise<SignInStatus> {
    const body: SetupRequest = { ...input, language: this.language.lang() };
    const answer = this.http.post<SignInResponse>('/api/setup', body, noRelogin());
    const { status } = await firstValueFrom(answer);
    this.markSetUp();
    created();
    return this.startedNewSession(status, input.email);
  }

  /** The instance has its admin (after A00, or `409 SETUP_ALREADY_COMPLETED` from someone else). */
  markSetUp(): void {
    this.configState.update((config) => config && { ...config, setupRequired: false });
  }

  /** A02 / A05: creates an account (with the token of an invitation link) and signs it in. */
  async register(input: AccountInput & { invitationToken?: string }): Promise<SignInStatus> {
    const body: RegisterRequest = { ...input, language: this.language.lang() };
    const answer = this.http.post<SignInResponse>('/api/auth/register', body, noRelogin());
    return this.startedNewSession((await firstValueFrom(answer)).status, input.email);
  }

  /** A03 and the re-login dialog D02. */
  async signIn(email: string, password: string): Promise<SignInStatus> {
    const body: LoginRequest = { email, password };
    const answer = this.http.post<SignInResponse>('/api/auth/login', body, noRelogin());
    return this.startedNewSession((await firstValueFrom(answer)).status, email);
  }

  /**
   * A06 and the second step of D02: a code of the authenticator app or a recovery code finishes the
   * pending sign-in. An expired one (`401 MFA_SIGN_IN_EXPIRED`) is dropped with a note for A03. If
   * only reading the new session failed, calling it again does just that: the code is used up.
   */
  async verifyCode(code: string): Promise<void> {
    if (!this.codeAccepted) {
      const body: MfaCodeRequest = { code };
      const answer = this.http.post<SignInResponse>('/api/auth/mfa/verify', body, noRelogin());
      try {
        await firstValueFrom(answer);
      } catch (error) {
        throw this.pendingFailed(error);
      }
      this.codeAccepted = true;
    }
    await this.completeSignIn();
  }

  /**
   * The token and the user of a new session; throws when they cannot be loaded. The step stays until
   * then, so its page or dialog can try again.
   */
  async completeSignIn(): Promise<void> {
    await this.csrf.refresh();
    const me = await this.loadUser();
    this.codeAccepted = this.codeAccepted && me !== null;
    if (me === null) throw new ApiError(401, null);
    this.setPending(null);
  }

  /**
   * Forgets a pending sign-in here (the user left, or it ended), with a note for A03. Only with a note
   * A03 also gets the address, so that nobody has to type it again.
   */
  dropPendingSignIn(note: SignInNote | null = null): void {
    const email = note === null ? null : this.pendingEmail;
    this.setPending(null);
    this.emailForSignIn = email;
    this.note = note;
    this.csrf.invalidate();
  }

  /** The address of a sign-in that ended with a note, for the field of A03; handed over once. */
  takeSignInEmail(): string | null {
    const email = this.emailForSignIn;
    this.emailForSignIn = null;
    return email;
  }

  /** Why the password is asked again; handed over once. */
  takeSignInNote(): SignInNote | null {
    const note = this.note;
    this.note = null;
    return note;
  }

  /**
   * Drops the pending sign-in if `error` says that it has ended; returns the error. An answer that
   * comes after the user left the step leaves no note for a later sign-in.
   */
  pendingFailed(error: unknown): unknown {
    if (error instanceof ApiError && this.pendingState() !== null) {
      if (error.code === ErrorCode.MFA_SIGN_IN_EXPIRED) this.dropPendingSignIn('expired');
      if (error.code === ErrorCode.MFA_ALREADY_ENABLED) this.dropPendingSignIn('alreadySetUp');
    }
    return error;
  }

  /** B25: the password changes and this session is replaced by a new one. */
  async changePassword(body: PasswordChangeRequest): Promise<void> {
    await firstValueFrom(this.http.put<null>('/api/auth/password', body));
    await this.csrf.refresh();
  }

  /**
   * A04 with mail: asks for a reset link by e-mail. The API answers the same for every address,
   * so nothing here tells whether an account exists.
   */
  async requestPasswordReset(email: string): Promise<void> {
    const body: PasswordForgotRequest = { email };
    await firstValueFrom(this.http.post<null>('/api/auth/password/forgot', body, noRelogin()));
  }

  /**
   * A04: sets a new password with a reset link. Every session of that user ends, so a session in
   * this browser ends here too; otherwise the next request asks for a new pre-session token.
   */
  async resetPassword(body: PasswordResetRequest): Promise<void> {
    await firstValueFrom(this.http.post<null>('/api/auth/password/reset', body, noRelogin()));
    if (this.meState()) this.endLocally();
    else this.csrf.invalidate();
  }

  /**
   * D01: ends the session on the server, then here. A session that had already expired counts as
   * signed out. Offline (no answer from FinTrack) the session ends on this device only, as D01 says:
   * the cache is cleared, the cookie stays until the next sign-out or its expiry. Any other failure
   * leaves the user signed in and is thrown. The cache is cleared first, in case the app is closed
   * before the answer; after a failure nothing is kept until the next start.
   * The same goes for Web Push: this browser gets no more messages from here on (ADR 0031).
   */
  async signOut(): Promise<void> {
    void this.offlineCache.clear();
    this.push.release();
    try {
      await firstValueFrom(this.http.post<null>('/api/auth/logout', null, noRelogin()));
    } catch (error) {
      const over = error instanceof ApiError && error.status === 401;
      if (!over && !isUnanswered(error)) throw error;
    }
    this.endLocally();
  }

  /**
   * Forgets the signed-in user here: the CSRF token, the offline cache and the account language go;
   * the appearance stays (ADR 0003).
   */
  endLocally(): void {
    this.meState.set(null);
    this.fromDevice = false;
    this.setPending(null);
    this.csrf.invalidate();
    void this.offlineCache.clear();
    this.language.useDeviceLanguage();
    this.endedSubject.next();
  }

  /**
   * After `403 CSRF_INVALID` of a signed-in user the cookie may belong to someone else by now (a
   * sign-out and sign-in in another tab). `retry`: the same user, or no session at all (the
   * request then answers `401` and D02 opens for this user). `other-user`: a different user took
   * over; here like after D02 (cache cleared, `ended`). `give-up`: `/api/auth/me` failed, so
   * the request is not sent again.
   */
  async checkUserAfterCsrfFailure(): Promise<'retry' | 'other-user' | 'give-up'> {
    const before = this.meState()?.user.id;
    if (before === undefined) return 'retry';
    const ticket = this.offlineCache.ticket();
    try {
      const me = await firstValueFrom(this.http.get<MeResponse>('/api/auth/me', noRelogin()));
      // Signed out meanwhile.
      if (this.meState()?.user.id !== before) return 'give-up';
      if (me.user.id === before) return 'retry';
      this.signedIn(me, ticket);
      return 'other-user';
    } catch (error) {
      return error instanceof ApiError && error.status === 401 ? 'retry' : 'give-up';
    }
  }

  /**
   * Reads `GET /api/auth/me` again after the server changed what it says (B18 and A05 make a
   * household active, leaving or dissolving one falls back to the private household). Unlike the
   * check at start, an expired session opens the re-login dialog (E5). An answer that is no longer
   * `wanted` when it arrives is dropped.
   */
  async refresh(wanted: () => boolean = () => true): Promise<void> {
    const ticket = this.offlineCache.ticket();
    const me = await firstValueFrom(this.http.get<MeResponse>('/api/auth/me'));
    if (wanted()) this.signedIn(me, ticket);
  }

  /**
   * FinTrack could not be reached: asks whether it can be again, and whose session the cookie is.
   *
   * - `silent`: still no answer.
   * - `ended`: the session of the user from the device is over; nothing of them stays here.
   * - `other-user`: somebody else has signed in since; they take over as after D02.
   * - `answered`: anything else. If a session that began in this tab has expired, the next read
   *   opens D02, which keeps the input of an open form (E5).
   */
  async confirm(): Promise<'silent' | 'ended' | 'other-user' | 'answered'> {
    const before = this.meState()?.user.id;
    const ticket = this.offlineCache.ticket();
    try {
      const me = await firstValueFrom(
        this.http.get<MeResponse>('/api/auth/me', noRelogin()).pipe(timeout(CONFIRM_MS)),
      );
      // Signed out meanwhile, or signed in on the page.
      if (before === undefined || this.meState()?.user.id !== before) return 'answered';
      this.signedIn(me, ticket);
      return me.user.id === before ? 'answered' : 'other-user';
    } catch (thrown) {
      const error = toApiError(thrown);
      if (isUnanswered(error)) return 'silent';
      const over = error.status === 401 && this.fromDevice && this.meState()?.user.id === before;
      if (!over) return 'answered';
      this.endLocally();
      return 'ended';
    }
  }

  /** S15: the user after `PATCH /api/me`. */
  updateUser(user: MeUser): void {
    this.change((me) => ({ ...me, user }));
  }

  /** S16: the preferences after `PATCH /api/me/preferences`; the notification settings are not kept here. */
  updatePreferences(preferences: Omit<PreferencesResponse, 'notifications' | 'pageViews'>): void {
    this.change((me) => ({
      ...me,
      activeHouseholdId: preferences.activeHouseholdId,
      preferences: {
        theme: preferences.theme,
        accent: preferences.accent,
        palette: preferences.palette,
        language: preferences.language,
      },
    }));
  }

  /** A newer role or switch of the active household; another household changes nothing here. */
  updateMembership(householdId: string, changes: Partial<HouseholdMembership>): void {
    this.change((me) =>
      me.activeMembership?.householdId === householdId
        ? { ...me, activeMembership: { ...me.activeMembership, ...changes } }
        : me,
    );
  }

  /** What an answer changed about the user; a start without a connection shows it as well. */
  private change(apply: (me: MeResponse) => MeResponse): void {
    const before = this.meState();
    if (!before) return;
    const me = apply(before);
    if (me === before) return;
    this.meState.set(me);
    // An answer to a request that was sent before the connection was lost does not confirm the user.
    if (!this.fromDevice) this.offlineCache.update(me, this.configState());
  }

  private async load(): Promise<void> {
    try {
      const config = await firstValueFrom(this.http.get<ConfigResponse>('/api/config'));
      this.configState.set(config);
      if (config.setupRequired) void this.offlineCache.clear();
      else await this.loadUser();
    } catch (error) {
      const stored = isUnanswered(error) ? await this.offlineCache.open() : null;
      if (stored) this.startFromDevice(stored);
      else this.unavailableState.set(true);
    }
  }

  /** The appearance is the one cached on the device: it may have been changed offline (ADR 0003). */
  private startFromDevice({ me, config }: StoredSession): void {
    this.connectivity.lost();
    this.fromDevice = true;
    this.configState.set(config);
    this.meState.set(me);
    this.language.useAccountLanguage(me.preferences.language);
  }

  /** `GET /api/auth/me`: the user, or `null` (401) when nobody is signed in. */
  private async loadUser(): Promise<MeResponse | null> {
    const ticket = this.offlineCache.ticket();
    try {
      const me = await firstValueFrom(this.http.get<MeResponse>('/api/auth/me', noRelogin()));
      this.signedIn(me, ticket, true);
      return me;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        this.meState.set(null);
        return null;
      }
      throw error;
    }
  }

  /**
   * After setup, sign-up and sign-in the cookie is a new one in any case. While a second factor is
   * missing nobody is signed in: the page goes to the step that `pendingStep` names.
   */
  private async startedNewSession(status: SignInStatus, email: string): Promise<SignInStatus> {
    // The cookie may be somebody else's from now on, also if the app is closed before it knows whose.
    void this.offlineCache.clear();
    if (status === 'signedIn') {
      await this.completeSignIn();
    } else {
      this.csrf.invalidate();
      this.setPending(status, email);
    }
    return status;
  }

  private setPending(step: PendingStep | null, email: string | null = null): void {
    this.pendingState.set(step);
    this.pendingEmail = email;
    this.emailForSignIn = null;
    this.codeAccepted = false;
  }

  /**
   * Takes the user of `GET /api/auth/me`. The account's appearance and language apply when a
   * session of this user starts here (start, A03, a different user). The same user carrying on –
   * D02 after an expired session, a refresh after a household change – keeps what the screen shows:
   * it already holds the user's latest choices, whose writes the interceptor sends again after D02
   * and whose answers update `me`; the older values of `/me` would undo them (E5).
   *
   * `ticket` was taken before the request; `starts` says that a session starts here in any case.
   */
  private signedIn(me: MeResponse, ticket: string, starts = false): void {
    const before = this.meState()?.user.id;
    const config = this.configState();
    let claim = ticket;
    if (before !== undefined && before !== me.user.id) {
      // Another user on this device: nothing of the previous one may stay (ADR 0005, 0014).
      const outdated = ticket !== this.offlineCache.ticket();
      void this.offlineCache.clear();
      if (!outdated) claim = this.offlineCache.ticket();
      this.endedSubject.next();
    }
    const begins = starts || this.fromDevice || before !== me.user.id;
    this.meState.set(me);
    this.fromDevice = false;
    if (begins) this.begunState.update((count) => count + 1);
    if (config) this.offlineCache.claim(me, config, claim, starts || before !== me.user.id);
    if (before === me.user.id) return;
    this.theme.useAccountAppearance(me.preferences);
    this.language.useAccountLanguage(me.preferences.language);
  }
}
