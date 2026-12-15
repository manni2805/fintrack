import { Injectable } from '@angular/core';

/**
 * Counts the state-changing requests of the app. The interceptor reports each one from its start to
 * its end, including the time it waits for a token or for D02. A read in the background uses it to
 * keep out of the way: its answer may be older than what a write has changed.
 */
@Injectable({ providedIn: 'root' })
export class RunningWrites {
  private running = 0;
  private startedCount = 0;

  /** Whether a write is on its way. */
  get any(): boolean {
    return this.running > 0;
  }

  /** How many writes have started so far; a different number means that there was one meanwhile. */
  get started(): number {
    return this.startedCount;
  }

  begin(): void {
    this.running++;
    this.startedCount++;
  }

  end(): void {
    this.running--;
  }
}
