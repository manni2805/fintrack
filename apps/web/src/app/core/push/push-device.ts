import { HttpClient, HttpContext } from '@angular/common/http';
import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { SwPush } from '@angular/service-worker';
import { ErrorCode, type PushSubscriptionRequest } from '@fintrack/shared';
import { firstValueFrom, timeout } from 'rxjs';
import {
  ApiError,
  SessionOverError,
  hasErrorCode,
  isUnanswered,
  toApiError,
} from '../api/api-error';
import { type Message, errorMessage } from '../api/error-message';
import { SKIP_RELOGIN } from '../api/skip-relogin';
import { SessionService } from '../auth/session.service';
import { INSTALL_DEVICE } from '../install/install';
import { Connectivity } from '../network/connectivity';
import { readAgain } from '../network/read-again';
import { PushBrowser, PushUnavailableError, hasKey } from './push-browser';

const SUBSCRIPTION_URL = '/api/push/subscription';

/** How long a request in the background waits for its answer. */
const BACKGROUND_MS = 15_000;

/**
 * - `checking`: not known yet;
 * - `on`, `off`: whether this browser takes messages for the signed-in user;
 * - `denied`: the user or the device forbids notifications for this page;
 * - `install`: an iPhone or iPad, where only the installed app can do it;
 * - `unsupported`: this browser cannot do it;
 * - `foreign`: its push service is none that FinTrack sends to.
 */
export type PushState =
  'checking' | 'on' | 'off' | 'denied' | 'install' | 'unsupported' | 'foreign';

const text = (key: string): Message => ({ key: `notificationSettings.device.${key}`, params: {} });

/** `PushSubscription.toJSON()` without its `expirationTime`, which the API refuses. */
function requestOf(subscription: PushSubscription): PushSubscriptionRequest {
  const { endpoint, keys } = subscription.toJSON();
  return {
    endpoint: endpoint ?? subscription.endpoint,
    keys: { p256dh: keys?.['p256dh'] ?? '', auth: keys?.['auth'] ?? '' },
  };
}

const isForeign = (error: unknown) =>
  error instanceof ApiError && error.fieldErrors['endpoint']?.code === 'IS_PUSH_ENDPOINT';

/**
 * Web Push on this device (S19, ADR 0031): turning it on and off, and keeping FinTrack informed. On
 * the server a subscription ends with its session, so every session that begins here registers the
 * browser again, if the user who signed in is the one who turned it on.
 *
 * What the switch shows is what the browser has, never a guess: after a lost answer a new
 * subscription is ended again, and turning off ends it before the server is asked. A push service
 * takes no messages for an ended subscription, whatever the server still knows. Only a registration
 * in the background can stay open; `unconfirmed` then says why.
 *
 * Nobody waits for it: neither the start nor signing in or out.
 */
@Injectable({ providedIn: 'root' })
export class PushDevice {
  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionService);
  private readonly browser = inject(PushBrowser);
  private readonly online = inject(Connectivity).online;
  private readonly without = without(inject(INSTALL_DEVICE));
  private readonly stateSignal = signal<PushState>('checking');
  private readonly wish = signal<boolean | null>(null);
  private readonly unconfirmedState = signal<Message | null>(null);
  /** The endpoint that the server has for this session. */
  private registered: string | null = null;

  readonly state = this.stateSignal.asReadonly();
  /** What the switch shows: the wish of the user until it has come true or failed. */
  readonly on = computed(() => this.wish() ?? this.stateSignal() === 'on');
  /** Something the user asked for is under way. */
  readonly busy = computed(() => this.wish() !== null);
  /** The device is on, but FinTrack has not confirmed it, for this reason. */
  readonly unconfirmed = this.unconfirmedState.asReadonly();

  constructor() {
    effect(() => {
      if (this.session.begun() === 0) return;
      untracked(() => void this.check(true));
    });
    readAgain(() => void this.check());
    const subscriptions = [
      // The browser has replaced its subscription by itself.
      inject(SwPush, { optional: true })?.pushSubscriptionChanges.subscribe(
        () => void this.check(),
      ),
      this.session.ended.subscribe(() => this.forget('checking')),
      this.browser.released.subscribe(() => this.forget('off')),
    ];
    inject(DestroyRef).onDestroy(() => subscriptions.forEach((each) => each?.unsubscribe()));
  }

  /**
   * Reads the state from the browser and registers the device if the server does not have it yet.
   * `begins`: a session has just begun; only then what somebody else left here is ended, because an
   * open tab may be behind.
   */
  check(begins = false): Promise<void> {
    return this.browser.run(async () => {
      const turn = this.browser.turn;
      if (begins) this.registered = null;
      const key = this.session.config()?.vapidPublicKey;
      const userId = this.session.user()?.id;
      if (!key || !userId) return;
      const { platform, mark } = this.browser;
      if (!platform) return this.show(this.without);
      try {
        const found = await this.browser.existing();
        const owner = await mark.owner(userId);
        if (turn !== this.browser.turn) return;
        const permission = platform.permission();
        if (owner !== 'me' || permission !== 'granted') {
          // Without the permission the browser has ended it. It is the user's turn to want it again.
          if (owner === 'me' || begins) {
            mark.clear();
            if (found) await this.browser.unsubscribe();
          }
          // What the user was told about the push service holds until the next try.
          if (this.stateSignal() === 'foreign' && permission === 'granted') return;
          return this.show(permission === 'denied' ? 'denied' : 'off');
        }
        await this.keep(found, key, turn);
      } catch {
        // The browser does not answer.
        if (turn === this.browser.turn) this.show('off');
      }
    });
  }

  /**
   * Turns it on; call it directly in a tap, because the browser asks for the permission. Resolves with
   * the reason if it failed; `state` says it when the browser cannot or may not.
   */
  async turnOn(): Promise<Message | null> {
    const { platform } = this.browser;
    if (!platform) return null;
    const turn = this.browser.nextTurn();
    this.wish.set(true);
    let permission: NotificationPermission;
    try {
      permission = await platform.ask();
    } catch {
      permission = platform.permission();
    }
    if (turn !== this.browser.turn) return null;
    if (permission !== 'granted') {
      this.show(permission === 'denied' ? 'denied' : 'off');
      return permission === 'denied' ? null : text('notAllowed');
    }
    return this.browser.run(() => this.subscribe(turn));
  }

  /** Turns it off; resolves with the reason if it is still on. */
  turnOff(): Promise<Message | null> {
    const turn = this.browser.nextTurn();
    const kept = this.browser.mark.read();
    this.browser.mark.clear();
    this.wish.set(false);
    return this.browser.run(() => this.end(turn, kept));
  }

  /** The device is on for this user: the browser has a subscription, and the server knows it. */
  private async keep(found: PushSubscription | null, key: string, turn: number): Promise<void> {
    let subscription = found;
    if (this.online() && !(subscription && hasKey(subscription, key))) {
      if (subscription) await this.browser.unsubscribe();
      if (turn !== this.browser.turn) return;
      subscription = await this.browser.subscribe(key);
      if (turn !== this.browser.turn) return void (await this.browser.unsubscribe());
    }
    this.show(subscription ? 'on' : 'off');
    if (!subscription || !this.online() || subscription.endpoint === this.registered) return;
    try {
      await this.register(subscription, true);
      if (turn === this.browser.turn) this.registered = subscription.endpoint;
    } catch (error) {
      if (turn !== this.browser.turn || error instanceof SessionOverError) return;
      if (isForeign(error)) {
        this.browser.mark.clear();
        await this.browser.unsubscribe();
        this.show('foreign');
      } else if (hasErrorCode(error, ErrorCode.PUSH_DISABLED)) {
        await this.session.refreshConfig();
      } else {
        this.unconfirmedState.set(errorMessage(error));
      }
    }
  }

  private async subscribe(turn: number): Promise<Message | null> {
    const key = this.session.config()?.vapidPublicKey;
    const userId = this.session.user()?.id;
    if (!key || !userId || turn !== this.browser.turn) return null;
    const { mark } = this.browser;
    let kept: string | null = null;
    try {
      const own = await mark.make(userId);
      const found = await this.browser.existing();
      // A new endpoint, so that messages for whoever had this one do not come here.
      const reuse = found && hasKey(found, key) && (await mark.owner(userId)) === 'me';
      if (found && !reuse) await this.browser.unsubscribe();
      if (turn !== this.browser.turn) return null;
      if (!mark.write(own)) {
        this.show('unsupported');
        return null;
      }
      kept = own;
      const subscription = await this.browser.subscribe(key);
      if (turn === this.browser.turn) {
        await this.register(subscription, false);
        if (turn === this.browser.turn) {
          this.registered = subscription.endpoint;
          this.show('on');
          return null;
        }
      }
      // Signed out or turned off meanwhile.
      await this.browser.unsubscribe();
      return null;
    } catch (error) {
      return this.failed(error, turn, kept);
    }
  }

  /** Nothing stays half on: the subscription goes again, and with it the messages. */
  private async failed(error: unknown, turn: number, kept: string | null): Promise<Message | null> {
    if (turn === this.browser.turn) this.browser.mark.clear();
    const stays = await this.end(turn, kept, isUnanswered(error));
    if (turn !== this.browser.turn || error instanceof SessionOverError) return null;
    if (stays) return stays;
    if (isForeign(error)) {
      this.show('foreign');
      return null;
    }
    if (hasErrorCode(error, ErrorCode.PUSH_DISABLED)) await this.session.refreshConfig();
    return error instanceof PushUnavailableError ? text(error.reason) : errorMessage(error);
  }

  /**
   * Ends the subscription in the browser, which is what counts, and tells the server. If the browser
   * does not do it, the server has to; if neither does, the device is still on.
   */
  private async end(turn: number, kept: string | null, tell = true): Promise<Message | null> {
    this.registered = null;
    let ended = true;
    try {
      await this.browser.unsubscribe();
    } catch {
      ended = false;
    }
    if (ended && turn === this.browser.turn) this.show('off');
    if (ended && !tell) return null;
    try {
      await this.answer(this.http.delete<null>(SUBSCRIPTION_URL, background()));
    } catch (error) {
      if (ended || turn !== this.browser.turn) return null;
      if (kept) this.browser.mark.write(kept);
      this.show('on');
      this.unconfirmedState.set(errorMessage(error));
      return errorMessage(error);
    }
    if (turn === this.browser.turn) this.show('off');
    return null;
  }

  private async register(subscription: PushSubscription, quiet: boolean): Promise<void> {
    const body = requestOf(subscription);
    if (quiet) await this.answer(this.http.post<null>(SUBSCRIPTION_URL, body, background()));
    else await firstValueFrom(this.http.post<null>(SUBSCRIPTION_URL, body));
  }

  /** The answer of a request in the background; silence counts as no answer. */
  private async answer(request: ReturnType<HttpClient['get']>): Promise<void> {
    try {
      await firstValueFrom(request.pipe(timeout(BACKGROUND_MS)));
    } catch (error) {
      throw toApiError(error);
    }
  }

  private show(state: PushState): void {
    this.stateSignal.set(state);
    this.wish.set(null);
    this.unconfirmedState.set(null);
  }

  private forget(state: PushState): void {
    this.registered = null;
    this.show(this.browser.platform ? state : this.without);
  }
}

/** Its `401` opens no dialog: the user did not ask for anything. */
const background = () => ({ context: new HttpContext().set(SKIP_RELOGIN, true) });

/** Why there is no Web Push here. */
const without = ({ ios, standalone }: { ios: boolean; standalone: boolean }): PushState =>
  ios && !standalone ? 'install' : 'unsupported';
