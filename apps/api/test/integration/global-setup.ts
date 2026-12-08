// Starts one PostgreSQL container for the whole integration test run. Every test file creates its
// own database in it (support.ts), so files stay independent. The image is read from
// compose.dev.yaml: the tests run against the same PostgreSQL digest as development and production.
import { randomBytes } from 'node:crypto';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { TestProject } from 'vitest/node';
import { pinTestcontainersImages, postgresImage } from './images.js';

export interface PostgresServer {
  host: string;
  port: number;
  user: string;
  password: string;
}

declare module 'vitest' {
  export interface ProvidedContext {
    postgres: PostgresServer;
  }
}

let container: StartedPostgreSqlContainer | undefined;

export async function setup(project: TestProject): Promise<void> {
  // Before the first container: Testcontainers starts Ryuk with it.
  pinTestcontainersImages(process.env);
  // A throwaway password for a container that lives only as long as this test run.
  const password = randomBytes(24).toString('hex');
  container = await new PostgreSqlContainer(postgresImage())
    .withUsername('fintrack_test')
    .withPassword(password)
    .withDatabase('postgres')
    .start();
  project.provide('postgres', {
    host: container.getHost(),
    port: container.getPort(),
    user: container.getUsername(),
    password,
  });
}

export async function teardown(): Promise<void> {
  await container?.stop();
}
