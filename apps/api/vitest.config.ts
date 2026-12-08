// Vitest for the NestJS API. esbuild (Vite's default) cannot emit decorator metadata, which Nest's
// dependency injection needs; SWC compiles the TypeScript sources instead.
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';
import { sharedSourceAlias } from './vitest.shared.js';

export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  resolve: { alias: sharedSourceAlias },
  test: {
    include: ['src/**/*.spec.ts'],
    environment: 'node',
  },
});
