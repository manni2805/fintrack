import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import type {
  ConfigResponse,
  LoginRequest,
  MeResponse,
  MeUser,
  PasswordChangeRequest,
  PasswordForgotRequest,
  PasswordResetRequest,
  PreferencesResponse,
  RegisterRequest,
  SetupRequest,
  SignInResponse,
  SignInStatus,
} from '@fintrack/shared';
import { type Observable, Subject, firstValueFrom } from 'rxjs';
import { LanguageService } from '../../i18n/language.service';
import { ApiError } from '../api/api-error';
import { SKIP_RELOGIN } from '../api/skip-relogin';
import { CsrfService } from '../api/csrf.service';
import { OfflineCache } from '../offline/offline-cache';
import { ThemeService } from '../theme/theme.service';

/**
 * The page a signed-in user starts on. S01 Overview does not exist yet, so until the goals slice
 * adds it the start page is S14 More.
 */
export const HOME_URL = '/more';

/** What sign-up and setup send besides the language, which the service adds. */
export type AccountInput = Omit<SetupRequest, 'language'>;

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
 */
@Injectable({ providedIn: 'root' })
export class SessionService {
  private readonly http = inject(HttpClient);
  private readonly csrf = inject(CsrfService);
  private readonly language = inject(LanguageService);
  private readonly theme = inject(ThemeService);
  private readonly offlineCache = inject(OfflineCache);
  private readonly endedSubject = new Subject<void>();
  private started: Promise<void> | null = null;

  private readonly configState = signal<ConfigResponse | null>(null);
  private readonly meState = signal<MeResponse | null>(null);
  private readonly unavailableState = signal(false);

  /** `GET /api/config`; `null` until loaded. */
  readonly config = this.configState.asReadonly();
  /** The signed-in user with preferences and households, or `null`. */
  readonly me = this.meState.asReadonly();
  readonly user = computed(() => this.meState()?.user ?? null);
  /** The API could not be reached at start. */
  readonly unavailable = this.unavailableState.asReadonly();
  /**
   * Emits when the signed-in user's session ends here or another user takes over (sign-out, the
   * re-login dialog discarded or a different user signed in): open sheets close and drop their
   * input (E5).
   */
  readonly ended: Observable<void> = this.endedSubject.asObservable();

  /** Loads configuration and user once; the route guards wait for it. */
  start(): Promise<void> {
    this.started ??= this.load();
    return this.started;
  }

  /** Tries again after the API was unavailable. */
  restart(): Promise<void> {
    this.started = null;
    this.unavailableState.set(false);
    return this.start();
  }

  /** A00: creates the instance admin and signs it in; the active language goes to the account. */
  async setUp(input: AccountInput): Promise<void> {
    const body: SetupRequest = { ...input, language: this.language.lang() };
    const answer = this.http.post<SignInResponse>('/api/setup', body, noRelogin());
    const { status } = await firstValueFrom(answer);
    this.markSetUp();
    await this.startedNewSession(status);
  }

  /** The instance has its admin (after A00, or `409 SETUP_ALREADY_COMPLETED` from someone else). */
  markSetUp(): void {
    this.configState.update((config) => config && { ...config, setupRequired: false });
  }

  /** A02 / A05: creates an account (with the token of an invitation link) and signs it in. */
  async register(input: AccountInput & { invitationToken?: string }): Promise<void> {
    const body: RegisterRequest = { ...input, language: this.language.lang() };
    const answer = this.http.post<SignInResponse>('/api/auth/register', body, noRelogin());
    await this.startedNewSession((await firstValueFrom(answer)).status);
  }

  /** A03 and the re-login dialog D02. */
  async signIn(email: string, password: string): Promise<MeResponse> {
    const body: LoginRequest = { email, password };
    const answer = this.http.post<SignInResponse>('/api/auth/login', body, noRelogin());
    return this.startedNewSession((await firstValueFrom(answer)).status);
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
   * signed out. Offline (no answer at all) the session ends on this device only, as D01 says: the
   * cache is cleared, the cookie stays until the next sign-out or its expiry. Any other failure
   * leaves the user signed in and is thrown.
   */
  async signOut(): Promise<void> {
    try {
      await firstValueFrom(this.http.post<null>('/api/auth/logout', null, noRelogin()));
    } catch (error) {
      if (!(error instanceof ApiError && (error.status === 401 || error.status === 0))) throw error;
    }
    this.endLocally();
  }

  /**
   * Forgets the signed-in user here: the CSRF token, the offline cache and the account language go;
   * the appearance stays (ADR 0003).
   */
  endLocally(): void {
    this.meState.set(null);
    this.csrf.invalidate();
    this.offlineCache.clear();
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
    try {
      const me = await firstValueFrom(this.http.get<MeResponse>('/api/auth/me', noRelogin()));
      if (me.user.id === before) return 'retry';
      this.signedIn(me);
      return 'other-user';
    } catch (error) {
      return error instanceof ApiError && error.status === 401 ? 'retry' : 'give-up';
    }
  }

  /**
   * Reads `GET /api/auth/me` again after the server changed what it says (B18 and A05 make a
   * household active, leaving or dissolving one falls back to the private household). Unlike the
   * check at start, an expired session opens the re-login dialog (E5).
   */
  async refresh(): Promise<void> {
    this.signedIn(await firstValueFrom(this.http.get<MeResponse>('/api/auth/me')));
  }

  /** S15: the user after `PATCH /api/me`. */
  updateUser(user: MeUser): void {
    this.meState.update((me) => me && { ...me, user });
  }

  /** S16: the preferences after `PATCH /api/me/preferences`. */
  updatePreferences(preferences: PreferencesResponse): void {
    this.meState.update(
      (me) =>
        me && {
          ...me,
          activeHouseholdId: preferences.activeHouseholdId,
          preferences: {
            theme: preferences.theme,
            accent: preferences.accent,
            palette: preferences.palette,
            language: preferences.language,
          },
        },
    );
  }

  private async load(): Promise<void> {
    try {
      const config = await firstValueFrom(this.http.get<ConfigResponse>('/api/config'));
      this.configState.set(config);
      if (!config.setupRequired) await this.loadUser();
    } catch {
      this.unavailableState.set(true);
    }
  }

  /** `GET /api/auth/me`: the user, or `null` (401) when nobody is signed in. */
  private async loadUser(): Promise<MeResponse | null> {
    try {
      const me = await firstValueFrom(this.http.get<MeResponse>('/api/auth/me', noRelogin()));
      this.signedIn(me);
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
   * After setup, sign-up and sign-in: the token and the user of the new session. While a second
   * factor is missing nobody is signed in; its screens come with the web slice of ADR 0024, until
   * then the page shows the general error.
   */
  private async startedNewSession(status: SignInStatus): Promise<MeResponse> {
    if (status !== 'signedIn') {
      this.csrf.invalidate();
      throw new ApiError(401, null);
    }
    await this.csrf.refresh();
    const me = await this.loadUser();
    if (!me) throw new ApiError(401, null);
    return me;
  }

  private signedIn(me: MeResponse): void {
    const before = this.meState()?.user.id;
    if (before !== undefined && before !== me.user.id) {
      // Another user on this device: nothing of the previous one may stay (ADR 0005, 0014).
      this.offlineCache.clear();
      this.endedSubject.next();
    }
    this.meState.set(me);
    this.theme.useAccountAppearance(me.preferences);
    this.language.useAccountLanguage(me.preferences.language);
  }
}
