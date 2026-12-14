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
    const ended = inject(SessionService).ended.subscribe(() => this.open.set(false));
    inject(DestroyRef).onDestroy(() => ended.unsubscribe());
  }

  /** The next step, unless the sheet was closed meanwhile: a key must not wait for the next time. */
  show(state: S): void {
    if (this.open()) this.current.set(state);
  }

  /** The recovery codes; they open the sheet again if it was closed while the code was checked. */
  showCodes(codes: string[]): void {
    this.current.set({ kind: 'codes', codes });
    this.codesArrived = !this.open();
    this.open.set(true);
  }

  /**
   * The user wants to close the sheet or to leave the page with it: closes it, but asks first while
   * the codes are not saved. `false`: stay.
   */
  async leave(): Promise<boolean> {
    if (this.open() && this.state().kind === 'codes' && !(await this.leaveCodes.confirm())) {
      return false;
    }
    this.open.set(false);
    return true;
  }
}
