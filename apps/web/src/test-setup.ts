// The app loads Pane's tokens.css and components.css and then FinTrack's own src/styles.css through the `styles` of
// angular.json; the unit tests do not get them from the build, so this setup file puts them into the page the same way
// and in the same order. Since Pane 0.2.0 its components bring no CSS of their own (CSP style-src 'self', ADR 0021,
// Pane ADR 0013), and FinTrack's building blocks have none either: host elements, empty slots and icons get their rules
// from these files, and jsdom computes the cascade, so a spec can ask getComputedStyle what they do.
// process.getBuiltinModule keeps node:fs out of the test bundle, which is built for the browser. The paths are
// relative to apps/web, where `ng test` runs.
import { TestBed } from '@angular/core/testing';
import { runTracked, testIsOver } from './testing/abandoned-test';

declare const process: {
  getBuiltinModule(id: 'node:fs'): { readFileSync(path: string, encoding: 'utf8'): string };
};

const fs = process.getBuiltinModule('node:fs');
for (const path of [
  'node_modules/@manni2805/pane/styles/tokens.css',
  'node_modules/@manni2805/pane/styles/components.css',
  'src/styles.css',
]) {
  const style = document.createElement('style');
  style.textContent = fs.readFileSync(path, 'utf8');
  document.head.append(style);
}

aroundEach((runTest) => runTracked(runTest));

beforeEach(({ onTestFinished }) => {
  // Pane takes its first language from <html lang>, and the specs of one worker share the page: without
  // this, a spec that ends in German decides how the next file formats numbers.
  document.documentElement.lang = 'en';

  // The specs of one worker also share the TestBed. Vitest skips the remaining `afterEach` hooks as soon as one
  // throws, and the reset of the TestBed is the last of them: a failing `http().verify()` left the TestBed as it was,
  // so every later test of the worker failed too, also in other files. `onTestFinished` runs in any case.
  onTestFinished(() => {
    testIsOver();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    try {
      TestBed.resetTestingModule();
    } finally {
      document.body.replaceChildren();
    }
  });
});
