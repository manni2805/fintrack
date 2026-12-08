// Vitest for the NestJS API. esbuild (Vite's default) cannot emit decorator metadata, which Nest's
// dependency injection needs; SWC compiles the TypeScript sources instead.
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';
import { sharedSourceAlias } from './vitest.shared.js';

export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  resolve: { alias: sharedSourceAlias },
  test: {
    // Unit tests of the sources, and of helpers of the integration tests that need no Docker.
    include: ['src/**/*.spec.ts', 'test/**/*.unit.spec.ts'],
    environment: 'node',
  },
});
