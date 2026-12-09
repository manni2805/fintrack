import { EnvironmentInjector, type Signal, createEnvironmentInjector, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LOADING_DELAY, type LoadingDelay, delayedLoading } from './loading-delay';

describe('delayedLoading', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const setup = (delay?: LoadingDelay) => {
    const loading = signal(false);
    const visible: Signal<boolean> = TestBed.runInInjectionContext(() =>
      delayedLoading(loading, delay),
    );
    /** Sets the source and lets the effect see it. */
    const set = (value: boolean) => {
      loading.set(value);
      TestBed.tick();
    };
    const wait = (ms: number) => {
      vi.advanceTimersByTime(ms);
      TestBed.tick();
    };
    TestBed.tick();
    return { loading, visible, set, wait };
  };

  it('uses the times of states.md: 1 s for content, 300 ms for buttons, shown at least 500 ms', () => {
    expect(LOADING_DELAY.content).toEqual({ delay: 1000, minimum: 500 });
    expect(LOADING_DELAY.button).toEqual({ delay: 300, minimum: 500 });
  });

  it('shows nothing during the first second of loading', () => {
    const { visible, set, wait } = setup();
    set(true);
    wait(999);
    expect(visible()).toBe(false);
  });

  it('shows the loading state after one second', () => {
    const { visible, set, wait } = setup();
    set(true);
    wait(1000);
    expect(visible()).toBe(true);
  });

  it('never shows it when loading ends within the delay', () => {
    const { visible, set, wait } = setup();
    set(true);
    wait(600);
    set(false);
    wait(5000);
    expect(visible()).toBe(false);
  });

  it('keeps it for the minimum time once shown', () => {
    const { visible, set, wait } = setup();
    set(true);
    wait(1000);
    wait(100);
    set(false);
    wait(399);
    expect(visible()).toBe(true);
    wait(1);
    expect(visible()).toBe(false);
  });

  it('hides it at once when it was shown long enough', () => {
    const { visible, set, wait } = setup();
    set(true);
    wait(1000);
    wait(2000);
    set(false);
    expect(visible()).toBe(false);
  });

  it('stays visible when loading starts again during the minimum time', () => {
    const { visible, set, wait } = setup();
    set(true);
    wait(1000);
    set(false);
    wait(200);
    set(true);
    wait(1000);
    expect(visible()).toBe(true);
    set(false);
    expect(visible()).toBe(false);
  });

  it('starts the delay again for a new load after it was hidden', () => {
    const { visible, set, wait } = setup();
    set(true);
    wait(1000);
    wait(500);
    set(false);
    expect(visible()).toBe(false);
    set(true);
    wait(999);
    expect(visible()).toBe(false);
    wait(1);
    expect(visible()).toBe(true);
  });

  it('takes the button times', () => {
    const { visible, set, wait } = setup(LOADING_DELAY.button);
    set(true);
    wait(299);
    expect(visible()).toBe(false);
    wait(1);
    expect(visible()).toBe(true);
  });

  it('shows it after the delay when the source starts out loading', () => {
    const loading = signal(true);
    const visible = TestBed.runInInjectionContext(() => delayedLoading(loading));
    TestBed.tick();
    expect(visible()).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(visible()).toBe(true);
  });

  it('stops its timers when its injector is destroyed', () => {
    const injector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    const loading = signal(false);
    const visible = delayedLoading(loading, LOADING_DELAY.content, injector);
    loading.set(true);
    TestBed.tick();
    injector.destroy();
    vi.advanceTimersByTime(5000);
    expect(visible()).toBe(false);
  });

  it('needs an injection context or an injector', () => {
    expect(() => delayedLoading(signal(false))).toThrow();
  });
});
