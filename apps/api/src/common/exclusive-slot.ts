/** The slot did not become free within the wait. */
export class SlotTimeout extends Error {
  constructor() {
    super('The slot did not become free in time');
    this.name = 'SlotTimeout';
  }
}

interface Waiter {
  grant: () => void;
}

/**
 * Runs one task at a time in this process; the others wait in order, each at most `waitMs`. A task
 * that gives up (time out or abort) never runs, and the slot is always given back when a task ends,
 * also when it throws.
 */
export class ExclusiveSlot {
  private busy = false;
  private readonly queue: Waiter[] = [];

  constructor(readonly waitMs: number) {}

  /** How many tasks are waiting for the slot. */
  get waiting(): number {
    return this.queue.length;
  }

  /**
   * Runs `task` once the slot is free. Rejects with {@link SlotTimeout} after `waitMs`, or with
   * the reason of `signal` when it aborts while waiting.
   */
  async run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    await this.acquire(signal);
    try {
      return await task();
    } finally {
      this.release();
    }
  }

  private acquire(signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted();
    if (!this.busy) {
      this.busy = true;
      return Promise.resolve();
    }
    return new Promise<void>((resolve, reject) => {
      const leave = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        const index = this.queue.indexOf(waiter);
        if (index >= 0) this.queue.splice(index, 1);
      };
      const waiter: Waiter = {
        grant: () => {
          leave();
          resolve();
        },
      };
      const timer = setTimeout(() => {
        leave();
        reject(new SlotTimeout());
      }, this.waitMs);
      const onAbort = () => {
        leave();
        reject(signal?.reason);
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      this.queue.push(waiter);
    });
  }

  /** Hands the slot to the next waiting task, or frees it. */
  private release(): void {
    const next = this.queue[0];
    if (next === undefined) this.busy = false;
    else next.grant();
  }
}
