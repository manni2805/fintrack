import {
  DestroyRef,
  Injector,
  type Signal,
  assertInInjectionContext,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';

/** When a loading state appears and how long it stays, in milliseconds. */
export interface LoadingDelay {
  /** Loading that ends sooner shows nothing. */
  delay: number;
  /** Once shown, the loading state stays at least this long, so it does not flash. */
  minimum: number;
}

/**
 * The times of `states.md` → Loading: a page area shows its `pn-skeleton` only after one second,
 * a button its `loading` after 300 ms (Pane brand book, "Feedback and loading"). The minimum of
 * 500 ms is FinTrack's choice; the spec leaves it open.
 */
export const LOADING_DELAY = {
  content: { delay: 1000, minimum: 500 },
  button: { delay: 300, minimum: 500 },
} as const satisfies Record<string, LoadingDelay>;

/**
 * Turns "is loading" into "show the loading state": `true` only after `delay` of loading, and
 * then for at least `minimum`, even when loading ends sooner. Loading that starts again while the
 * state is still shown keeps it.
 *
 * Call it in an injection context (a field of a component or service) or pass an injector; the
 * timers stop when that injector is destroyed.
 *
 * ```ts
 * protected readonly skeleton = delayedLoading(this.goals.isLoading);
 * protected readonly saving = delayedLoading(this.save.isPending, LOADING_DELAY.button);
 * ```
 */
export function delayedLoading(
  loading: Signal<boolean>,
  options: LoadingDelay = LOADING_DELAY.content,
  injector?: Injector,
): Signal<boolean> {
  if (!injector) {
    assertInInjectionContext(delayedLoading);
    injector = inject(Injector);
  }
  const visible = signal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let shownAt = 0;

  const stop = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const later = (ms: number, then: () => void) => {
    timer = setTimeout(() => {
      timer = undefined;
      then();
    }, ms);
  };

  effect(
    () => {
      const busy = loading();
      untracked(() => {
        stop();
        if (busy && !visible()) {
          later(options.delay, () => {
            shownAt = Date.now();
            visible.set(true);
          });
        } else if (!busy && visible()) {
          const left = shownAt + options.minimum - Date.now();
          if (left > 0) later(left, () => visible.set(false));
          else visible.set(false);
        }
      });
    },
    { injector },
  );
  injector.get(DestroyRef).onDestroy(stop);

  return visible.asReadonly();
}
