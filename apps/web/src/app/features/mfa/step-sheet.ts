import {
  DestroyRef,
  type ModelSignal,
  type Signal,
  type WritableSignal,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { SessionService } from '../../core/auth/session.service';
import { LeaveCodes } from './leave-codes';

/** A little longer than the exit motion of a Pane sheet. */
const CLOSED_AFTER_MS = 400;

/** The codes are shown only once, so every sheet with this step asks before it closes. */
export interface CodesState {
  kind: 'codes';
  codes: string[];
}

/**
 * What B29 and B30 share: a declarative `pn-sheet` that walks through steps. `PnSheet.open()` closes
 * without asking (Pane candidate), so here `closed` only asks and the sheet decides. The current
 * step with its key or codes is kept until the exit motion has ended and is then forgotten; the
 * session ending closes the sheet (E5). Create it in an injection context.
 */
export class StepSheet<S extends { kind: string }> {
  private readonly leaveCodes = inject(LeaveCodes);
  private readonly current: WritableSignal<S | CodesState>;
  readonly state: Signal<S | CodesState>;
  /** Whether the steps are rendered: while the sheet is open and during its exit motion. */
  readonly rendered = signal(false);

  /** The codes came while the sheet was closed. */
  private codesArrived = false;
  /** Settled once every request for codes was answered or the session ended. */
  private codesOnTheWay: Promise<unknown> = Promise.resolve();
  /** Requests for codes so far, and the newest of them whose codes were shown. */
  private codeRequests = 0;
  private newestShown = 0;
  private sessionOver = false;
  private readonly sessionEnds: Promise<void>;

  constructor(
    private readonly open: ModelSignal<boolean>,
    private readonly first: S,
  ) {
    this.current = signal<S | CodesState>(first);
    this.state = this.current.asReadonly();
    effect((onCleanup) => {
      if (this.open()) {
        this.rendered.set(true);
        return;
      }
      if (!untracked(this.rendered)) return;
      const timer = setTimeout(() => {
        this.rendered.set(false);
        this.current.set(this.first);
      }, CLOSED_AFTER_MS);
      onCleanup(() => {
        clearTimeout(timer);
        // Opened again during the exit motion: from the start, unless codes are the reason.
        if (this.codesArrived) this.codesArrived = false;
        else this.current.set(this.first);
      });
    });
    const session = inject(SessionService);
    const destroyRef = inject(DestroyRef);
    this.sessionEnds = new Promise((resolve) => {
      const ended = session.ended.subscribe(() => {
        this.sessionOver = true;
        this.open.set(false);
        resolve();
      });
      destroyRef.onDestroy(() => ended.unsubscribe());
    });
  }

  /** The next step, unless the sheet was closed meanwhile: a key must not wait for the next time. */
  show(state: S): void {
    if (this.open()) this.current.set(state);
  }

  /**
   * Shows the recovery codes of a request. They exist only in its answer, so they open the sheet
   * again if it was closed meanwhile, and `leavePage()` waits for them. Not beyond the session: the
   * request may itself wait for the navigation that a user change in another tab started, and codes
   * that still arrive belong to a user who is gone. Closing allows a second request while the first
   * one runs: its codes replace those of the first, so a late first answer is not shown.
   */
  showCodes(request: Promise<string[]>): Promise<void> {
    const number = ++this.codeRequests;
    const shown = request.then((codes) => {
      if (this.sessionOver || number < this.newestShown) return;
      this.newestShown = number;
      this.current.set({ kind: 'codes', codes });
      this.codesArrived = !this.open();
      this.open.set(true);
    });
    const answered = Promise.allSettled([this.codesOnTheWay, shown]);
    this.codesOnTheWay = Promise.race([this.sessionEnds, answered]);
    return shown;
  }

  /** The user leaves the page with the sheet: as `leave()`, after codes that are on their way. */
  async leavePage(): Promise<boolean> {
    await this.codesOnTheWay;
    return this.leave();
  }

  /**
   * The user wants to close the sheet: closes it, but asks first while the codes are not saved.
   * `false`: stay.
   */
  async leave(): Promise<boolean> {
    if (this.open() && this.state().kind === 'codes' && !(await this.leaveCodes.confirm())) {
      return false;
    }
    this.open.set(false);
    return true;
  }
}
