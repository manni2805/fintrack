import { LOADING_DELAY } from '../app/building-blocks/loading-delay/loading-delay';
import { showLoadingStates, withoutLoadingStates } from './loading-states';

describe('withoutLoadingStates', () => {
  withoutLoadingStates();

  it('puts every loading state off for longer than a test can take', () => {
    expect(LOADING_DELAY.button.delay).toBeGreaterThan(1_000_000);
    expect(LOADING_DELAY.content.delay).toBeGreaterThan(1_000_000);
  });

  it('is taken back for one test by showLoadingStates()', () => {
    showLoadingStates();
    expect(LOADING_DELAY.button.delay).toBe(300);
    expect(LOADING_DELAY.content.delay).toBe(1000);
  });

  it('holds again in the next test', () => {
    expect(LOADING_DELAY.button.delay).toBeGreaterThan(1_000_000);
  });
});
