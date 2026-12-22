import type { ConfigResponse, MeResponse } from '@fintrack/shared';

/** Answers older than this are never shown and are deleted (ADR 0014). */
export const MAX_AGE_MS = 30 * 24 * 60 * 60_000;
/** A device whose clock was set back would otherwise keep answers for longer. */
const CLOCK_TOLERANCE_MS = 24 * 60 * 60_000;
/** The answers of all addresses together, the oldest go first (ADR 0028). */
export const MAX_ENTRIES = 200;
/** All answers together, in characters of JSON. */
export const MAX_TOTAL_SIZE = 5_000_000;
/** An answer that is larger is not kept at all. */
export const MAX_ENTRY_SIZE = 1_000_000;
/** The pages and filters of one list. */
export const MAX_PER_LIST = 10;

const DATABASE = 'fintrack-offline';
const OWNER = 'owner';
const ENTRIES = 'entries';
const BODIES = 'bodies';
const ALL = [OWNER, ENTRIES, BODIES];

/** The user the database belongs to, as the server confirmed them last. */
export interface Owner {
  userId: string;
  /** The value of the device's epoch when the data was started; another one makes it worthless. */
  epoch: string;
  /** Changes with the household and the rights: an answer from before belongs to neither. */
  version: string;
  /** The households and rights the answers were given for. */
  scope: string;
  me: MeResponse;
  config: ConfigResponse;
  /** When the server confirmed the user, in milliseconds. */
  at: number;
}

export type Claim = Omit<Owner, 'version'> & {
  /** Whether the database may be taken from nobody or from somebody else. */
  takeOver: boolean;
};

/** Who asks: the owner must still be the same, or nothing is read or written. */
export type Holder = Pick<Owner, 'userId' | 'epoch' | 'version'>;

/** An answer without its body, so that the limits need not read all bodies. */
interface Entry {
  key: string;
  path: string;
  at: number;
  size: number;
}

export interface Kept {
  body: unknown;
  at: number;
}

const isFresh = (at: number, now: number) =>
  now - at <= MAX_AGE_MS && now - at >= -CLOCK_TOLERANCE_MS;

/**
 * What the app keeps on the device for reading without a connection (ADR 0014, 0028): one owner and
 * the answers to their requests. Every read and write checks the owner in the transaction that does it,
 * so a tab that is still open can neither read nor fill what another tab has emptied.
 *
 * Every method may fail, e.g. because the disk is full or the browser has closed the database;
 * `OfflineCache` treats that as “nothing kept”.
 */
export class OfflineStore {
  private database: Promise<IDBDatabase> | null = null;

  constructor(private readonly factory: IDBFactory) {}

  /**
   * Takes the database for a user the server has just confirmed; what belongs to somebody else or to
   * nobody, or was read with other rights, is deleted in the same transaction. Resolves with the
   * version to use, or with `null` if the user may not have it.
   */
  claim({ takeOver, ...claim }: Claim): Promise<string | null> {
    return this.transaction('readwrite', async (tx) => {
      const owner = await this.owner(tx);
      const same = owner?.epoch === claim.epoch && owner.userId === claim.userId;
      if (!same && !takeOver) return null;
      let version = owner?.version;
      if (!same || version === undefined || owner?.scope !== claim.scope) {
        this.empty(tx);
        version = crypto.randomUUID();
      }
      tx.objectStore(OWNER).put({ ...claim, version } satisfies Owner, OWNER);
      await this.trim(tx, claim.at);
      return version;
    });
  }

  /** The owner, for a start without a connection; everything is deleted if there is none to show. */
  open(epoch: string, now: number): Promise<Owner | null> {
    return this.transaction('readwrite', async (tx) => {
      const owner = await this.owner(tx);
      if (owner?.epoch === epoch && isFresh(owner.at, now)) {
        await this.trim(tx, now);
        return owner;
      }
      this.empty(tx);
      return null;
    });
  }

  read(holder: Holder, key: string, now: number): Promise<Kept | null> {
    return this.transaction('readonly', async (tx) => {
      if (!(await this.isHeldBy(tx, holder))) return null;
      const entry = await result<Entry | undefined>(tx.objectStore(ENTRIES).get(key));
      if (!entry || !isFresh(entry.at, now)) return null;
      const text = await result<string>(tx.objectStore(BODIES).get(key));
      return { body: JSON.parse(text) as unknown, at: entry.at };
    });
  }

  write(holder: Holder, key: string, body: unknown, now: number): Promise<void> {
    const text = JSON.stringify(body);
    return this.transaction('readwrite', async (tx) => {
      if (!(await this.isHeldBy(tx, holder))) return;
      if (text.length > MAX_ENTRY_SIZE) return this.delete(tx, [key]);
      const entry: Entry = { key, path: pathOf(key), at: now, size: text.length };
      tx.objectStore(ENTRIES).put(entry);
      tx.objectStore(BODIES).put(text, key);
      await this.trim(tx, now);
    });
  }

  /** Deletes the answers of an address and of all below it. */
  remove(holder: Holder, path: string): Promise<void> {
    return this.transaction('readwrite', async (tx) => {
      if (!(await this.isHeldBy(tx, holder))) return;
      const entries = await this.entries(tx);
      const below = entries.filter((one) => one.path === path || one.path.startsWith(`${path}/`));
      this.delete(tx, keysOf(below));
    });
  }

  /** Deletes everything; if the database is damaged, the database itself. */
  async clear(): Promise<void> {
    try {
      await this.transaction('readwrite', async (tx) => this.empty(tx));
    } catch {
      await this.close();
      await result(this.factory.deleteDatabase(DATABASE));
    }
  }

  private empty(tx: IDBTransaction): void {
    for (const name of ALL) tx.objectStore(name).clear();
  }

  private owner(tx: IDBTransaction): Promise<Owner | undefined> {
    return result<Owner | undefined>(tx.objectStore(OWNER).get(OWNER));
  }

  private async isHeldBy(tx: IDBTransaction, holder: Holder): Promise<boolean> {
    const owner = await this.owner(tx);
    return (
      owner?.userId === holder.userId &&
      owner.epoch === holder.epoch &&
      owner.version === holder.version
    );
  }

  private entries(tx: IDBTransaction): Promise<Entry[]> {
    return result<Entry[]>(tx.objectStore(ENTRIES).getAll());
  }

  /** Deletes what is too old, then the oldest until every limit is met. */
  private async trim(tx: IDBTransaction, now: number): Promise<void> {
    const newestFirst = (await this.entries(tx)).sort((a, b) => b.at - a.at);
    const perPath = new Map<string, number>();
    let count = 0;
    let size = 0;
    const surplus = newestFirst.filter((entry) => {
      const ofList = perPath.get(entry.path) ?? 0;
      const fits =
        isFresh(entry.at, now) &&
        ofList < MAX_PER_LIST &&
        count < MAX_ENTRIES &&
        size + entry.size <= MAX_TOTAL_SIZE;
      if (!fits) return true;
      perPath.set(entry.path, ofList + 1);
      count++;
      size += entry.size;
      return false;
    });
    this.delete(tx, keysOf(surplus));
  }

  private delete(tx: IDBTransaction, keys: string[]): void {
    for (const key of keys) {
      tx.objectStore(ENTRIES).delete(key);
      tx.objectStore(BODIES).delete(key);
    }
  }

  /** Runs `work` in one transaction and resolves once it is stored. */
  private async transaction<T>(
    mode: IDBTransactionMode,
    work: (tx: IDBTransaction) => Promise<T>,
  ): Promise<T> {
    const tx = await this.begin(mode);
    const stored = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error('aborted'));
    });
    try {
      const answer = await work(tx);
      await stored;
      return answer;
    } catch (error) {
      stored.catch(() => undefined);
      try {
        tx.abort();
      } catch {
        // It has ended already.
      }
      throw error;
    }
  }

  private async begin(mode: IDBTransactionMode): Promise<IDBTransaction> {
    try {
      return (await this.connect()).transaction(ALL, mode);
    } catch {
      // The browser may have closed the connection in the background: once more with a new one.
      await this.close();
      return (await this.connect()).transaction(ALL, mode);
    }
  }

  private connect(): Promise<IDBDatabase> {
    this.database ??= this.openDatabase();
    return this.database;
  }

  private async openDatabase(): Promise<IDBDatabase> {
    const request = this.factory.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(OWNER);
      request.result.createObjectStore(ENTRIES, { keyPath: 'key' });
      request.result.createObjectStore(BODIES);
    };
    const database = await result(request);
    // Another tab deletes the database, or brings a newer version of it.
    database.onversionchange = () => void this.close();
    database.onclose = () => (this.database = null);
    return database;
  }

  private async close(): Promise<void> {
    const database = this.database;
    this.database = null;
    try {
      (await database)?.close();
    } catch {
      // It was never open.
    }
  }
}

const keysOf = (entries: Entry[]) => entries.map(({ key }) => key);

const pathOf = (key: string) => key.split('?')[0] ?? key;

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('failed'));
  });
}
