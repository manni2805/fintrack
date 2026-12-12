import { Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';

/**
 * Work that runs after the response was sent, such as the lookup, link and mail of a password
 * reset request: the response then takes the same time whether the account exists or not
 * (ADR 0012). A failing task is logged by name and error class only – never its message, which
 * may hold personal data (ADR 0019). Shutdown waits for running tasks.
 */
@Injectable()
export class BackgroundTasks implements OnApplicationShutdown {
  private readonly logger = new Logger('BackgroundTasks');
  private readonly pending = new Set<Promise<void>>();

  /** Starts `task` after the current request handler has returned. */
  run(name: string, task: () => Promise<void>): void {
    const promise = (async () => {
      await new Promise((resolve) => setImmediate(resolve));
      try {
        await task();
      } catch (error) {
        this.logger.error({
          message: 'Background task failed',
          task: name,
          error: error instanceof Error ? error.name : typeof error,
        });
      }
    })();
    this.pending.add(promise);
    void promise.finally(() => this.pending.delete(promise));
  }

  /** Resolves when no task is running, including tasks started meanwhile. */
  async drain(): Promise<void> {
    while (this.pending.size > 0) await Promise.all([...this.pending]);
  }

  async onApplicationShutdown(): Promise<void> {
    await this.drain();
  }
}
