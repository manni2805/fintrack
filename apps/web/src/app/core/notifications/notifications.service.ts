import { HttpClient } from '@angular/common/http';
import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { SwPush } from '@angular/service-worker';
import type {
  NotificationInfo,
  NotificationListResponse,
  NotificationUpdateRequest,
} from '@fintrack/shared';
import { firstValueFrom } from 'rxjs';
import { ApiError, toApiError } from '../api/api-error';
import { ForegroundRefresh } from '../auth/foreground-refresh';
import { SessionService } from '../auth/session.service';
import { CLOCK } from '../clock';
import { HouseholdsService } from '../households/households.service';
import { Connectivity } from '../network/connectivity';
import { readAgain } from '../network/read-again';

const LIST_URL = '/api/notifications';

/** The address of S18. */
export const NOTIFICATIONS_URL = '/notifications';

/**
 * The signed-in user's notifications of all households (S18) and the unread count of the bell
 * (`GET /api/notifications`, ADR 0026). The list is read when a session starts, after a switch of
 * the household, when the app returns to the foreground (as often as `ForegroundRefresh` reads the
 * rights), when a Web Push arrives while the app is open (ADR 0031) and after S18 changed something;
 * there is no polling timer. A read is quiet while signed
 * out, and only the answer of the last read counts. Nothing is kept beyond the session.
 */
@Injectable({ providedIn: 'root' })
export class NotificationsService {
  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionService);
  private readonly online = inject(Connectivity).online;
  private readonly clock = inject(CLOCK);
  private readonly list = signal<NotificationListResponse | null>(null);
  private readonly errorState = signal<ApiError | null>(null);
  /** Counts the reads and the changes: an answer that a later read or change overtook is dropped. */
  private reads = 0;
  /** The read on its way, if any, and its answer. */
  private running: { read: number; answer: Promise<ApiError | null> } | null = null;

  /** Newest first; `null` until the first answer of the session. */
  readonly items = computed(() => this.list()?.items ?? null);
  /** The unread ones the user may see now; 0 while unknown. */
  readonly unreadCount = computed(() => this.list()?.unreadCount ?? 0);
  /** Why the last read failed; an older list stays. */
  readonly error = this.errorState.asReadonly();

  constructor() {
    const households = inject(HouseholdsService);
    // The id, not the user: a refresh of the session brings a new object for the same user.
    const userId = computed(() => this.session.user()?.id ?? null);
    effect(() => {
      const user = userId();
      households.activeId();
      if (user) untracked(() => void this.refresh());
    });
    const ended = this.session.ended.subscribe(() => {
      this.reads++;
      this.list.set(null);
      this.errorState.set(null);
    });
    readAgain(() => void this.refresh());
    const returned = inject(ForegroundRefresh).returned.subscribe(() => void this.refresh());
    // Whatever the message says, there may be something new.
    const pushed = inject(SwPush, { optional: true })?.messages.subscribe(() => {
      if (this.session.user() && this.online()) void this.load();
    });
    inject(DestroyRef).onDestroy(() => {
      ended.unsubscribe();
      pushed?.unsubscribe();
      returned.unsubscribe();
    });
  }

  /**
   * Reads the list for the bell: only while signed in, and quietly; offline only as long as nothing is
   * known, which the device may know (ADR 0028). A read on its way that nothing has overtaken is
   * enough (S18 and the start of a session read at the same time).
   */
  async refresh(): Promise<void> {
    if (!this.session.user() || (!this.online() && this.list())) return;
    if (this.running?.read === this.reads) await this.running.answer;
    else await this.load();
  }

  /** Reads the list; resolves with the error of this read, if it failed. */
  load(): Promise<ApiError | null> {
    const read = ++this.reads;
    const answer = this.read(read);
    this.running = { read, answer };
    return answer;
  }

  private async read(read: number): Promise<ApiError | null> {
    try {
      const list = await firstValueFrom(this.http.get<NotificationListResponse>(LIST_URL));
      if (read !== this.reads) return null;
      this.list.set(list);
      this.errorState.set(null);
      return null;
    } catch (thrown) {
      const error = toApiError(thrown);
      if (read !== this.reads) return null;
      this.errorState.set(error);
      return error;
    } finally {
      if (this.running?.read === read) this.running = null;
    }
  }

  /**
   * Marks one as read (`PATCH`, which keeps the first `readAt`), then reads the list again. `gone`:
   * the notification is no longer there for the user – deleted with its goal or account, of a
   * household left, or of an area that is no longer shared (404). Any other failure is thrown.
   */
  async markRead(id: string): Promise<'read' | 'gone'> {
    const body: NotificationUpdateRequest = { read: true };
    try {
      const updated = await firstValueFrom(
        this.http.patch<NotificationInfo>(`${LIST_URL}/${encodeURIComponent(id)}`, body),
      );
      this.change((items) => items.map((item) => (item.id === id ? updated : item)));
      void this.refresh();
      return 'read';
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 404)) throw error;
      this.change((items) => items.filter((item) => item.id !== id));
      void this.refresh();
      return 'gone';
    }
  }

  /** “Mark all as read”: every one the user may see; then the list is read again. */
  async markAllRead(): Promise<void> {
    await firstValueFrom(this.http.post<null>(`${LIST_URL}/read-all`, null));
    const readAt = this.clock().toISOString();
    this.change((items) => items.map((item) => (item.readAt ? item : { ...item, readAt })));
    void this.refresh();
  }

  /** Applies a change here at once; a read that was on its way may be older and is dropped. */
  private change(apply: (items: NotificationInfo[]) => NotificationInfo[]): void {
    this.reads++;
    this.list.update((list) => {
      if (!list) return list;
      const items = apply(list.items);
      const unread = (all: NotificationInfo[]) => all.filter((item) => !item.readAt).length;
      const unreadCount = Math.max(0, list.unreadCount - (unread(list.items) - unread(items)));
      return { items, unreadCount };
    });
  }
}
