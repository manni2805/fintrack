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
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { firstValueFrom } from 'rxjs';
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
  /** Settled once no request can bring codes any more that have to be shown. */
  private codesOnTheWay: Promise<unknown> = Promise.resolve();
  /** Requests for codes so far, and the newest of them whose codes were shown. */
  private codeRequests = 0;
  private newestShown = 0;
  /** How often a session ended here: an answer from before does not count. */
  private endings = 0;
  private readonly destroyRef = inject(DestroyRef);
  private readonly sessionEnded = inject(SessionService).ended;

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
    this.sessionEnded.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.endings++;
      this.open.set(false);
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
    const endings = this.endings;
    const shown = request.then((codes) => {
      if (endings !== this.endings || number < this.newestShown) return;
      this.newestShown = number;
      this.current.set({ kind: 'codes', codes });
      this.codesArrived = !this.open();
      this.open.set(true);
    });
    const ended = firstValueFrom(this.sessionEnded.pipe(takeUntilDestroyed(this.destroyRef)), {
      defaultValue: undefined,
    });
    // The codes of an older request count only if this one fails.
    const older = this.codesOnTheWay;
    this.codesOnTheWay = Promise.race([ended, shown.catch(() => older)]);
    return shown;
  }

  /** Whether leaving the page would lose codes, once those on their way are here. */
  async holdsCodes(): Promise<boolean> {
    await this.codesOnTheWay;
    return this.showsCodes();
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
    if (this.showsCodes() && !(await this.leaveCodes.confirm())) return false;
    this.open.set(false);
    return true;
  }

  private showsCodes(): boolean {
    return this.open() && this.state().kind === 'codes';
  }
}
