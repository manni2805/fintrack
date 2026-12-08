import type { MigrationInterface } from 'typeorm';

/**
 * Empty starting point of the schema. It marks a database as managed by FinTrack's migrations; the
 * feature slices add their tables in migrations after it.
 */
export class Baseline1796688000000 implements MigrationInterface {
  name = 'Baseline1796688000000';

  async up(): Promise<void> {
    // Nothing to create yet.
  }

  async down(): Promise<void> {
    // Nothing to drop.
  }
}
