// Settings shared by the unit and integration test configurations.
import { fileURLToPath } from 'node:url';

/**
 * Tests import @fintrack/shared from its TypeScript sources, so they run without building
 * packages/shared first. The build (tsc) still uses its compiled output.
 */
export const sharedSourceAlias = {
  '@fintrack/shared': fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url)),
};
