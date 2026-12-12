import { Injectable, Logger, type OnApplicationShutdown, Optional } from '@nestjs/common';

/** How many tasks run at once, and how many more wait for a free slot. */
export interface BackgroundTaskLimits {
  running: number;
  queued: number;
}

/**
 * A reset-by-mail request opens one SMTP connection; the rate limits bound it per client, but
 * not across many client addresses. Four at once and 100 waiting keep a flood from exhausting
 * connections and memory.
 */
export const BACKGROUND_TASK_LIMITS: BackgroundTaskLimits = { running: 4, queued: 100 };

interface Job {
  name: string;
  task: () => Promise<void>;
  done: () => void;
}

/**
 * Work that runs after the response was sent, such as the lookup, link and mail of a password
 * reset request: the response then takes the same time whether the account exists or not
 * (ADR 0012). At most `running` tasks run at once; up to `queued` more wait, and beyond that a
 * task is dropped. Dropped and failing tasks are logged by name (and error class) only – never a
 * message, which may hold personal data (ADR 0019). Shutdown waits for running and queued tasks.
 */
@Injectable()
export class BackgroundTasks implements OnApplicationShutdown {
  private readonly logger = new Logger('BackgroundTasks');
  private readonly pending = new Set<Promise<void>>();
  private readonly queue: Job[] = [];
  private running = 0;

  constructor(@Optional() private readonly limits: BackgroundTaskLimits = BACKGROUND_TASK_LIMITS) {}

  /**
   * Starts `task` after the current request handler has returned, or queues it while the limit
   * of running tasks is reached. Returns false if the queue is full and the task was dropped.
   */
  run(name: string, task: () => Promise<void>): boolean {
    if (this.running + this.queue.length >= this.limits.running + this.limits.queued) {
      this.logger.warn({ message: 'Background task dropped', task: name });
      return false;
    }
    const promise = new Promise<void>((done) => this.queue.push({ name, task, done }));
    this.pending.add(promise);
    void promise.finally(() => this.pending.delete(promise));
    setImmediate(() => this.next());
    return true;
  }

  /** Resolves when no task is running or queued, including tasks started meanwhile. */
  async drain(): Promise<void> {
    while (this.pending.size > 0) await Promise.all([...this.pending]);
  }

  async onApplicationShutdown(): Promise<void> {
    await this.drain();
  }

  private next(): void {
    while (this.running < this.limits.running) {
      const job = this.queue.shift();
      if (job === undefined) return;
      this.running += 1;
      void this.execute(job);
    }
  }

  private async execute(job: Job): Promise<void> {
    try {
      await job.task();
    } catch (error) {
      this.logger.error({
        message: 'Background task failed',
        task: job.name,
        error: error instanceof Error ? error.name : typeof error,
      });
    } finally {
      this.running -= 1;
      job.done();
      this.next();
    }
  }
}
