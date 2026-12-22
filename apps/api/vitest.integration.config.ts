// Integration tests of the API against a real PostgreSQL (Testcontainers, no database mocks).
// `pnpm test:integration`; Docker must be running. SWC compiles the sources for the same reason as
// in vitest.config.ts (decorator metadata).
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';
import { sharedSourceAlias } from './vitest.shared.js';

export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  resolve: { alias: sharedSourceAlias },
  test: {
    include: ['test/integration/**/*.spec.ts'],
    exclude: ['test/**/*.unit.spec.ts'],
    environment: 'node',
    globalSetup: ['test/integration/global-setup.ts'],
    // Pulling and starting the container takes a while on the first run.
    hookTimeout: 180_000,
    testTimeout: 60_000,
    // The teardown removes the databases of the run from a shared server; the default of 10 seconds
    // would end the process in the middle of it.
    teardownTimeout: 180_000,
  },
});
