import { Baseline1796688000000 } from './1796688000000-Baseline.js';

/**
 * Every migration in the order it runs. Listed explicitly instead of a file glob, so the API, the
 * migration command, the TypeORM CLI and the tests load exactly the same set. Add new migrations at
 * the end.
 */
export const migrations = [Baseline1796688000000];
