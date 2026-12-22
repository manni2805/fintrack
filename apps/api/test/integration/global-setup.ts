// Starts one PostgreSQL and one Mailpit container for the whole integration test run. Every test
// file creates its own database in PostgreSQL (support.ts), so files stay independent; mail tests
// use addresses of their own and read them through the Mailpit API (mailpit.ts). The images are
// read from compose.dev.yaml: the tests run against the same digests as development.
import { randomBytes } from 'node:crypto';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { GenericContainer, type StartedTestContainer, Wait } from 'testcontainers';
import type { TestProject } from 'vitest/node';
import { mailpitImage, pinTestcontainersImages, postgresImage } from './images.js';

export interface PostgresServer {
  host: string;
  port: number;
  user: string;
  password: string;
}

export interface MailpitServer {
  host: string;
  smtpPort: number;
  /** Base URL of the Mailpit HTTP API, e.g. `http://localhost:32768`. */
  apiUrl: string;
}

declare module 'vitest' {
  export interface ProvidedContext {
    postgres: PostgresServer;
    mailpit: MailpitServer;
    /** Part of the name of every database and role this run creates (test-databases.ts). */
    runId: string;
  }
}

const MAILPIT_SMTP_PORT = 1025;
const MAILPIT_HTTP_PORT = 8025;

let postgres: StartedPostgreSqlContainer | undefined;
let mailpit: StartedTestContainer | undefined;

export async function setup(project: TestProject): Promise<void> {
  // Before the first container: Testcontainers starts Ryuk with it.
  pinTestcontainersImages(process.env);
  // A throwaway password for a container that lives only as long as this test run.
  const password = randomBytes(24).toString('hex');
  [postgres, mailpit] = await Promise.all([
    new PostgreSqlContainer(postgresImage())
      .withUsername('fintrack_test')
      .withPassword(password)
      .withDatabase('postgres')
      .start(),
    new GenericContainer(mailpitImage())
      .withExposedPorts(MAILPIT_SMTP_PORT, MAILPIT_HTTP_PORT)
      .withWaitStrategy(Wait.forHttp('/readyz', MAILPIT_HTTP_PORT))
      .start(),
  ]);
  project.provide('runId', randomBytes(6).toString('hex'));
  project.provide('postgres', {
    host: postgres.getHost(),
    port: postgres.getPort(),
    user: postgres.getUsername(),
    password,
  });
  project.provide('mailpit', {
    host: mailpit.getHost(),
    smtpPort: mailpit.getMappedPort(MAILPIT_SMTP_PORT),
    apiUrl: `http://${mailpit.getHost()}:${mailpit.getMappedPort(MAILPIT_HTTP_PORT)}`,
  });
}

export async function teardown(): Promise<void> {
  await Promise.all([postgres?.stop(), mailpit?.stop()]);
}
