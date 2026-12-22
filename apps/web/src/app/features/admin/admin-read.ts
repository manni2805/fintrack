import { computed, effect, inject, signal, untracked } from '@angular/core';
import { delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { PageFocus } from '../../building-blocks/page-focus/page-focus';
import { type ApiError, toApiError } from '../../core/api/api-error';
import { SessionService } from '../../core/auth/session.service';
import { readAgain } from '../../core/network/read-again';

/**
 * What a page of the administration reads, and whether it may: only while the session says that the
 * user is the administrator. If the role goes to somebody else, the data is dropped at once and
 * nothing more is asked; if the user gets it, the page reads. `ft-admin-state` shows the rest.
 *
 * `about` names what is read (the id in the address): another one starts anew. Create it in an
 * injection context.
 */
export class AdminRead<T> {
  private readonly session = inject(SessionService);
  private readonly focus = inject(PageFocus);
  private readonly dataState = signal<T | null>(null);
  private readonly errorState = signal<ApiError | null>(null);
  /** Requests so far: only the answer to the newest one counts. */
  private reads = 0;
  private reading = false;

  readonly allowed = computed(() => this.session.user()?.isInstanceAdmin === true);
  /** `null` until it is loaded. */
  readonly data = this.dataState.asReadonly();
  /** Why the last read failed; what was read before stays. */
  readonly error = this.errorState.asReadonly();
  readonly skeleton = delayedLoading(
    computed(() => this.allowed() && this.data() === null && this.error() === null),
  );

  constructor(
    private readonly read: () => Promise<T>,
    about: () => unknown = () => null,
  ) {
    let before = false;
    effect(() => {
      about();
      const allowed = this.allowed();
      untracked(() => {
        this.supersede();
        this.dataState.set(null);
        this.errorState.set(null);
        if (allowed) void this.load();
        // What had the focus is gone with the content.
        else if (before) this.focus.keep();
        before = allowed;
      });
    });
    readAgain(() => void this.load());
  }

  /** Reads (again); what is shown stays until the answer is here. */
  async load(): Promise<void> {
    if (!this.allowed()) return;
    const read = ++this.reads;
    this.reading = true;
    this.errorState.set(null);
    try {
      const data = await this.read();
      if (read === this.reads) this.dataState.set(data);
    } catch (error) {
      if (read !== this.reads) return;
      const failure = toApiError(error);
      // Nothing of somebody who has been deleted meanwhile stays on the page.
      if (failure.status === 404) this.gone(failure);
      else this.errorState.set(failure);
    } finally {
      if (read === this.reads) this.reading = false;
    }
  }

  /**
   * Shows more or less of what was read, unless it is gone. Unlike after `update`, a read that is on
   * its way still counts: nothing has changed on the server.
   */
  replace(data: T): void {
    if (this.dataState() !== null) this.dataState.set(data);
  }

  /**
   * What the answer to a change says about the data. A read that is on its way may be from before the
   * change, so it is made again.
   */
  update(change: (data: T) => T): void {
    const again = this.supersede();
    this.dataState.update((data) => data && change(data));
    if (again) void this.load();
  }

  /** The read that is on its way does not count any more; whether there was one. */
  private supersede(): boolean {
    const reading = this.reading;
    this.reads++;
    this.reading = false;
    return reading;
  }

  /** “Retry”: its button is gone afterwards, so the title takes the focus. */
  async retry(): Promise<void> {
    await this.load();
    this.focus.keep();
  }

  /** It does not exist any more, as an answer said. */
  gone(error: ApiError): void {
    this.supersede();
    this.dataState.set(null);
    this.errorState.set(error);
    this.focus.keep();
  }
}
