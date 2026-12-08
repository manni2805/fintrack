// Vitest configuration for the cross-platform Node scripts in tools/.
// The apps and packages run their own tests (`pnpm -r run test`).
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tools/**/*.spec.mjs'],
    environment: 'node',
  },
});
