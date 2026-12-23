import {
  LOADING_DELAY,
  type LoadingDelay,
} from '../app/building-blocks/loading-delay/loading-delay';

/** The longest time a timer can have, about 25 days. */
const NEVER = 2 ** 31 - 1;

/**
 * Buttons and pages do not show their loading state in these tests, however long an answer takes. On a busy computer
 * a test needs longer than the 300 ms of a button until it answers the request. The button then stays disabled for
 * another 500 ms, so a click on it does nothing and it cannot get the focus back. Call it in a `describe`; a
 * test of the loading state itself calls `showLoadingStates()` first. Used by specs only.
 */
export function withoutLoadingStates(): void {
  beforeEach(() => {
    for (const times of Object.values<LoadingDelay>(LOADING_DELAY)) {
      vi.spyOn(times, 'delay', 'get').mockReturnValue(NEVER);
    }
  });
}

/** Gives one test in a `describe` with `withoutLoadingStates()` the real times back. Call it before the page opens. */
export function showLoadingStates(): void {
  for (const times of Object.values<LoadingDelay>(LOADING_DELAY)) {
    vi.spyOn(times, 'delay', 'get').mockRestore();
  }
}
