// Starts one PostgreSQL and one Mailpit container for the whole integration test run. If the shared
// test server runs (`pnpm test:db:start`), the run uses that PostgreSQL instead and removes its
// databases at the end. Every test file creates its own database in PostgreSQL (support.ts), so
// files stay independent; mail tests use addresses of their own and read them through the Mailpit
// API (mailpit.ts). The images are read from compose.dev.yaml: the tests run against the same
// digests as development.
import { randomBytes } from 'node:crypto';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { GenericContainer, type StartedTestContainer, Wait } from 'testcontainers';
import type { TestProject } from 'vitest/node';
import { mailpitImage, pinTestcontainersImages, postgresImage } from './images.js';
import { findSharedPostgres } from './shared-postgres.js';
import { dropRun, onServer } from './test-databases.js';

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
let removeDatabases: (() => Promise<void>) | undefined;

/** The shared test server, if there is one that this run can use; says why if it cannot. */
async function sharedPostgres(): Promise<PostgresServer | undefined> {
  const shared = await findSharedPostgres(postgresImage());
  if (shared === undefined) return undefined;
  let reason: string;
  if ('server' in shared) {
    try {
      await onServer({ ...shared.server, connectTimeoutMS: 30_000 }, (postgres) =>
        postgres.query('SELECT 1'),
      );
      console.log('Integration tests: using the shared PostgreSQL server');
      return shared.server;
    } catch {
      reason = 'it does not answer';
    }
  } else {
    reason = shared.unusable;
  }
  console.log(`Integration tests: own PostgreSQL container, not the shared server: ${reason}`);
  return undefined;
}

/** A PostgreSQL container that lives only as long as this test run. */
async function ownPostgres(): Promise<PostgresServer> {
  const password = randomBytes(24).toString('hex');
  postgres = await new PostgreSqlContainer(postgresImage())
    .withUsername('fintrack_test')
    .withPassword(password)
    .withDatabase('postgres')
    .start();
  return {
    host: postgres.getHost(),
    port: postgres.getPort(),
    user: postgres.getUsername(),
    password,
  };
}

export async function setup(project: TestProject): Promise<void> {
  // Before the first container: Testcontainers starts Ryuk with it.
  pinTestcontainersImages(process.env);
  const runId = randomBytes(6).toString('hex');
  const shared = await sharedPostgres();
  if (shared !== undefined) removeDatabases = () => dropRun(shared, runId);
  const [server, startedMailpit] = await Promise.all([
    shared ?? ownPostgres(),
    new GenericContainer(mailpitImage())
      .withExposedPorts(MAILPIT_SMTP_PORT, MAILPIT_HTTP_PORT)
      .withWaitStrategy(Wait.forHttp('/readyz', MAILPIT_HTTP_PORT))
      .start(),
  ]);
  mailpit = startedMailpit;
  project.provide('runId', runId);
  project.provide('postgres', server);
  project.provide('mailpit', {
    host: mailpit.getHost(),
    smtpPort: mailpit.getMappedPort(MAILPIT_SMTP_PORT),
    apiUrl: `http://${mailpit.getHost()}:${mailpit.getMappedPort(MAILPIT_HTTP_PORT)}`,
  });
}

export async function teardown(): Promise<void> {
  await Promise.all([removeDatabases?.(), postgres?.stop(), mailpit?.stop()]);
}
