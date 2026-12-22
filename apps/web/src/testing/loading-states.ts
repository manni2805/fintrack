import {
  LOADING_DELAY,
  type LoadingDelay,
} from '../app/building-blocks/loading-delay/loading-delay';

/** The longest time a timer can have, about 25 days. */
const NEVER = 2 ** 31 - 1;

/**
 * Buttons and pages do not show their loading state in these tests, however long an answer takes. On a busy computer
 * a test needs longer than the 300 ms of a button until it answers the request. The button then stays disabled for
 * another 500 ms, so a click on it does nothing and it cannot get the focus back. Call it in a `describe`; not for
 * tests of the loading state itself. Used by specs only.
 */
export function withoutLoadingStates(): void {
  beforeEach(() => {
    for (const times of Object.values<LoadingDelay>(LOADING_DELAY)) {
      vi.spyOn(times, 'delay', 'get').mockReturnValue(NEVER);
    }
  });
}
