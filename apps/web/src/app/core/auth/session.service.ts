import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import type {
  ConfigResponse,
  LoginRequest,
  MeResponse,
  MeUser,
  PasswordChangeRequest,
  PasswordResetRequest,
  PreferencesResponse,
  RegisterRequest,
  SetupRequest,
} from '@fintrack/shared';
import { firstValueFrom } from 'rxjs';
import { LanguageService } from '../../i18n/language.service';
import { ApiError } from '../api/api-error';
import { CsrfService } from '../api/csrf.service';
import { ThemeService } from '../theme/theme.service';

/**
 * The page a signed-in user starts on. S01 Overview does not exist yet, so until the goals slice
 * adds it the start page is S14 More.
 */
export const HOME_URL = '/more';

/** What sign-up and setup send besides the language, which the service adds. */
export type AccountInput = Omit<SetupRequest, 'language'>;

/**
 * The session as the web app knows it: the instance configuration of `GET /api/config`, the
 * signed-in user of `GET /api/auth/me` and the steps that change them. The session itself is the
 * `HttpOnly` cookie, which the app never sees; this service only keeps what the API said about
 * it, in memory.
 *
 * Every step that replaces the session (setup, sign-up, sign-in, password change) fetches the new
 * CSRF token before it resolves.
 * A signed-in user's language and appearance come from the account: the language for this
 * session only, the appearance also into the device cache (ADR 0003).
 */
@Injectable({ providedIn: 'root' })
export class SessionService {
  private readonly http = inject(HttpClient);
  private readonly csrf = inject(CsrfService);
  private readonly language = inject(LanguageService);
  private readonly theme = inject(ThemeService);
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
    await firstValueFrom(this.http.post<null>('/api/setup', body));
    this.markSetUp();
    await this.startedNewSession();
  }

  /** The instance has its admin (after A00, or `409 SETUP_ALREADY_COMPLETED` from someone else). */
  markSetUp(): void {
    this.configState.update((config) => config && { ...config, setupRequired: false });
  }

  /** A02 / A05: creates an account (with the token of an invitation link) and signs it in. */
  async register(input: AccountInput & { invitationToken?: string }): Promise<void> {
    const body: RegisterRequest = { ...input, language: this.language.lang() };
    await firstValueFrom(this.http.post<null>('/api/auth/register', body));
    await this.startedNewSession();
  }

  /** A03 sign-in. */
  async signIn(email: string, password: string): Promise<MeResponse> {
    const body: LoginRequest = { email, password };
    await firstValueFrom(this.http.post<null>('/api/auth/login', body));
    return this.startedNewSession();
  }

  /** B25: the password changes and this session is replaced by a new one. */
  async changePassword(body: PasswordChangeRequest): Promise<void> {
    await firstValueFrom(this.http.put<null>('/api/auth/password', body));
    await this.csrf.refresh();
  }

  /**
   * A04: sets a new password with a reset link. Every session of that user ends, so a session in
   * this browser counts as ended too; the next request asks for a new pre-session token.
   */
  async resetPassword(body: PasswordResetRequest): Promise<void> {
    await firstValueFrom(this.http.post<null>('/api/auth/password/reset', body));
    this.meState.set(null);
    this.csrf.invalidate();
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
      const me = await firstValueFrom(this.http.get<MeResponse>('/api/auth/me'));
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

  /** After a step that started a new session: its CSRF token and its user. */
  private async startedNewSession(): Promise<MeResponse> {
    await this.csrf.refresh();
    const me = await this.loadUser();
    if (!me) throw new ApiError(401, null);
    return me;
  }

  private signedIn(me: MeResponse): void {
    this.meState.set(me);
    this.theme.useAccountAppearance(me.preferences);
    this.language.useAccountLanguage(me.preferences.language);
  }
}
