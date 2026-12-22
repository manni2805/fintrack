import { DOCUMENT, Injectable, inject } from '@angular/core';
import type { ConfigResponse, MeResponse } from '@fintrack/shared';
import { CLOCK } from '../clock';
import type { Kept, OfflineStore } from './offline-store';

/**
 * `localStorage` key of the epoch: a random value that is replaced whenever the kept data must go. It is
 * not personal data.
 */
export const EPOCH_KEY = 'fintrack-offline-epoch';

/** A database that does not answer must not keep a page waiting. */
const PATIENCE_MS = 3_000;

/** The right to keep and read answers for a user; a new one is needed after every change. */
export interface Lease {
  readonly userId: string;
  readonly epoch: string;
  readonly scope: string;
  /** Resolves once the database belongs to the user; `null` if it does not. */
  readonly version: Promise<string | null>;
}

/** What a start without a connection shows. */
export interface StoredSession {
  me: MeResponse;
  config: ConfigResponse;
}

/** Which data the answers were given for: another household or other rights make them worthless. */
const scopeOf = ({ activeHouseholdId, activeMembership, households }: MeResponse) =>
  JSON.stringify([
    activeHouseholdId,
    activeMembership,
    households.map(({ id, role, canEdit }) => [id, role, canEdit]),
  ]);

/**
 * The answers of the API that the app keeps on the device for the signed-in user, to be read without a
 * connection (ADR 0014, 0028). Language and appearance are not part of it (ADR 0003).
 *
 * They belong to the user whose session the server confirmed last (`claim()`), and `lease` is this
 * tab's right to them. `clear()` ends every right at once: it replaces the epoch in `localStorage`
 * before anything else, synchronously, and data of another epoch is never read. So nothing is shown
 * even if the app is closed before the database is empty; the next start deletes the rest.
 *
 * Nothing here fails or blocks: without a database (private window, full disk, blocked by the browser)
 * the app works as if nothing were kept. The database code is loaded when it is first needed.
 */
@Injectable({ providedIn: 'root' })
export class OfflineCache {
  private readonly now = inject(CLOCK);
  private readonly device = deviceOf(inject(DOCUMENT).defaultView);
  private store: Promise<OfflineStore> | null = null;
  /** One after the other, so that an answer is never written after the deletion that follows it. */
  private queue: Promise<unknown> = Promise.resolve();
  private last: { me: MeResponse; config: ConfigResponse } | null = null;
  private current: Lease | null = null;

  /** Whether this browser lets the app keep anything. */
  get available(): boolean {
    return this.device !== null;
  }

  /** This tab's right to keep answers now; `null` while signed out or without a database. */
  get lease(): Lease | null {
    return this.current;
  }

  /**
   * To be taken before a request that asks who is signed in: if the data was cleared before its
   * answer arrives, `claim()` refuses it.
   */
  ticket(): string {
    return this.epoch();
  }

  /**
   * The server has confirmed the user. `signedIn` says that a session of theirs begins here (sign-in
   * or start of the app); only then the data may be taken from nobody or from somebody else.
   * Otherwise a tab that is still open would fill again what a sign-out in another tab has emptied.
   */
  claim(me: MeResponse, config: ConfigResponse, ticket: string, signedIn: boolean): void {
    if (!this.device) return;
    if (ticket !== this.epoch()) return;
    this.last = { me, config };
    // Without one, data left by nobody would look like that of the first user.
    const epoch = ticket || this.renewEpoch();
    const userId = me.user.id;
    const scope = scopeOf(me);
    const at = this.now().getTime();
    const claim = { userId, epoch, scope, me, config, at, takeOver: signedIn };
    const version = this.run(async (store) =>
      // Another tab may have cleared the data since.
      epoch === this.epoch() ? store.claim(claim) : null,
    );
    const { current } = this;
    const same = current?.userId === userId && current.epoch === epoch && current.scope === scope;
    const lease = same ? current : { userId, epoch, scope, version };
    this.current = lease;
    void Promise.all([version, lease.version]).then(([granted, held]) => {
      // Refused, or another tab has claimed it for other rights since.
      if (granted === held && granted !== null) return;
      if (this.current === lease) this.current = granted === null ? null : { ...lease, version };
    });
  }

  /** The user or their rights as an answer has changed them here. */
  update(me: MeResponse, config: ConfigResponse | null): void {
    if (this.current?.userId === me.user.id && config) {
      this.claim(me, config, this.current.epoch, false);
    }
  }

  /**
   * Another household is the active one, or its members changed: nothing of before may stay, and an
   * answer that is still on its way is not kept. The user stays the owner.
   */
  changeHousehold(): void {
    const { last } = this;
    const mine = this.current !== null && this.current.epoch === this.epoch();
    void this.clear();
    if (mine && last) this.claim(last.me, last.config, this.ticket(), true);
  }

  /**
   * Deletes everything the app keeps for offline reading. It counts from this moment on, in every tab;
   * the promise resolves when the database is empty as well, or cannot be reached.
   */
  async clear(): Promise<void> {
    this.current = null;
    this.last = null;
    if (!this.device) return;
    this.renewEpoch();
    await this.run((store) => store.clear());
  }

  /** For a start without a connection: who was confirmed last on this device, if anybody may be shown. */
  async open(): Promise<StoredSession | null> {
    if (!this.device) return null;
    const epoch = this.epoch();
    const owner = await this.patiently(
      this.run((store) => store.open(epoch, this.now().getTime())),
    );
    if (!owner || epoch !== this.epoch()) return null;
    const { userId, scope, version, me, config } = owner;
    this.current = { userId, epoch, scope, version: Promise.resolve(version) };
    this.last = { me, config };
    return { me, config };
  }

  /** Whether there is a user to show without an answer from the server. */
  async hasSession(): Promise<boolean> {
    return this.current !== null || (await this.open()) !== null;
  }

  /** Keeps an answer, unless the right it was asked with has ended. */
  keep(lease: Lease | null, key: string, body: unknown): void {
    // Not when its turn comes: the time is shown (“As of …”) and decides what goes first.
    const at = this.now().getTime();
    this.withLease(lease, (store, holder) => store.write(holder, key, body, at));
  }

  /** Deletes the answers of an address and of all below it. */
  remove(lease: Lease | null, path: string): void {
    this.withLease(lease, (store, holder) => store.remove(holder, path));
  }

  /** The answer to the same request that was kept last. */
  async find(lease: Lease | null, key: string): Promise<Kept | null> {
    const found = await this.patiently(
      this.withLease(lease, (store, holder) => store.read(holder, key, this.now().getTime())),
    );
    return this.isValid(lease) ? found : null;
  }

  private isValid(lease: Lease | null): lease is Lease {
    return lease !== null && lease === this.current && lease.epoch === this.epoch();
  }

  private withLease<T>(
    lease: Lease | null,
    work: (
      store: OfflineStore,
      holder: { userId: string; epoch: string; version: string },
    ) => Promise<T>,
  ): Promise<T | null> {
    if (!this.isValid(lease)) return Promise.resolve(null);
    return this.run(async (store) => {
      const version = await lease.version;
      if (version === null || !this.isValid(lease)) return null;
      return work(store, { userId: lease.userId, epoch: lease.epoch, version });
    });
  }

  private run<T>(work: (store: OfflineStore) => Promise<T>): Promise<T | null> {
    const done = this.queue
      .then(() => this.load())
      .then(work)
      .catch(() => null);
    this.queue = done;
    return done;
  }

  private load(): Promise<OfflineStore> {
    const { device } = this;
    if (!device) return Promise.reject(new Error('no database'));
    this.store ??= import('./offline-store')
      .then((module) => new module.OfflineStore(device.databases))
      .catch((error: unknown) => {
        this.store = null;
        throw error;
      });
    return this.store;
  }

  private patiently<T>(work: Promise<T | null>): Promise<T | null> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(null), PATIENCE_MS);
      void work.then((value) => {
        clearTimeout(timer);
        resolve(value);
      });
    });
  }

  private epoch(): string {
    try {
      return this.device?.storage.getItem(EPOCH_KEY) ?? '';
    } catch {
      return '';
    }
  }

  private renewEpoch(): string {
    const epoch = crypto.randomUUID();
    const storage = this.device?.storage;
    try {
      storage?.setItem(EPOCH_KEY, epoch);
    } catch {
      // Full: without an epoch the data does not count either.
      storage?.removeItem(EPOCH_KEY);
    }
    return epoch;
  }
}

/** Both storages, or nothing: without the epoch the database could not be emptied for certain. */
function deviceOf(window: Window | null): { databases: IDBFactory; storage: Storage } | null {
  try {
    if (!window?.indexedDB || !window.localStorage || !crypto.randomUUID) return null;
    const { indexedDB: databases, localStorage: storage } = window;
    storage.setItem(EPOCH_KEY, storage.getItem(EPOCH_KEY) ?? '');
    return { databases, storage };
  } catch {
    return null;
  }
}
