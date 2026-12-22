// Stops the code of a test that is already over. After a time limit Vitest gives up waiting for the test, but its code
// goes on in the background: it would answer the requests of the next test, or set up the TestBed before the next test
// configures it. Used by the test setup and by the helpers of test-app.ts, which specs call all the time.
interface TestRun {
  over: boolean;
}
declare const process: {
  getBuiltinModule(id: 'node:async_hooks'): {
    AsyncLocalStorage: new () => {
      run<T>(store: TestRun, code: () => T): T;
      getStore(): TestRun | undefined;
    };
  };
};

/** The test that the running code belongs to, also after an `await`. */
const tests = new (process.getBuiltinModule('node:async_hooks').AsyncLocalStorage)();

/** Runs a test with its hooks, so that its code is recognised. */
export const runTracked = <T>(code: () => T): T => tests.run({ over: false }, code);

/** Call it in the test when it and its hooks are through. */
export function testIsOver(): void {
  const test = tests.getStore();
  if (test) test.over = true;
}

/** Throws when the test that calls it is already over. */
export function stopIfAbandoned(): void {
  if (tests.getStore()?.over) throw new Error('This test is over, its code was abandoned.');
}
