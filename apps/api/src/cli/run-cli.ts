import { parseArgs } from 'node:util';
import { isEmail } from 'class-validator';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import {
  AccountWithoutPasswordError,
  type CreatedResetLink,
  PasswordResetLinks,
} from '../auth/password/password-reset-links.js';
import { removeSecondFactor } from '../auth/mfa/remove-second-factor.js';
import { endSessionsOfUser } from '../auth/session/end-sessions.js';
import { lockUser } from '../auth/sign-in/lock-user.js';
import type { Clock } from '../common/clock.js';
import { ConfigError, type DatabaseConfig } from '../config/app-config.js';
import { createDataSourceOptions } from '../database/data-source-options.js';
import { SchemaNotUpToDateError, assertSchemaUpToDate } from '../database/migrate.js';
import { isNewEmail, normalizeEmail } from '../identity/email.js';
import { AppInvitationService } from '../invitations/app-invitation.service.js';

/**
 * Admin commands of the API image (ADR 0001, ADR 0010): `node dist/cli.js <command>`, run in the
 * `api` container with `docker compose exec api …`. No HTTP: whoever can run a command in the
 * container is the instance's operator. A command prints its one link on stdout and everything
 * else on stderr, writes nothing to disk (the container is read-only) and logs nothing.
 */
export const CLI_USAGE = [
  'Usage: node dist/cli.js <command>',
  '',
  'Commands:',
  '  invite [--email <address>]  Create an app invitation (valid 7 days) and print its link once.',
  '                              With --email only that address can use it.',
  '  reset-link <email>          Create a password reset link for an account (valid 24 hours)',
  "                              and print it once; the account's older unused link stops working.",
  '  mfa-reset <email>           Remove the second factor and the recovery codes of an account and',
  '                              end its sessions, for someone who lost both. Prints no link.',
  '  help                        Show this text.',
].join('\n');

/** Longest e-mail address accepted, as in the API's DTOs. */
const EMAIL_MAX_LENGTH = 254;

export type CliCommand =
  | { name: 'invite'; email: string | null }
  | { name: 'reset-link'; email: string }
  | { name: 'mfa-reset'; email: string }
  | { name: 'help' };

export interface CliIo {
  /** stdout: only the link (or the help text). */
  out(text: string): void;
  /** stderr: notes and errors; never a token. */
  err(text: string): void;
}

/** What a command needs: `DATABASE_*` and `APP_URL` from the environment, and the clock. */
export interface CliContext {
  database: DatabaseConfig;
  appOrigin: string;
  clock: Clock;
}

export class CliUsageError extends Error {
  override name = 'CliUsageError';
}

/** An e-mail address argument, normalised like the API does (trimmed, NFC); throws if invalid. */
function emailArgument(value: string | undefined): string {
  const email = normalizeEmail(value ?? '') as string;
  if (email === '' || email.length > EMAIL_MAX_LENGTH || !isEmail(email)) {
    throw new CliUsageError('Not a valid e-mail address.');
  }
  return email;
}

/** The address of an invitation: only one that the sign-up accepts as well. */
function newEmailArgument(value: string): string {
  const email = emailArgument(value);
  if (!isNewEmail(email)) throw new CliUsageError('Not a valid e-mail address.');
  return email;
}

/** Parses and validates the arguments; throws `CliUsageError` with a message for the operator. */
export function parseCommand(argv: readonly string[]): CliCommand {
  const [name, ...rest] = argv;
  let parsed: { values: { email?: string | undefined }; positionals: string[] };
  try {
    parsed = parseArgs({
      args: rest,
      options: { email: { type: 'string' } },
      allowPositionals: true,
      strict: true,
    });
  } catch {
    throw new CliUsageError('Unknown or incomplete option.');
  }
  const { values, positionals } = parsed;
  switch (name) {
    case 'invite':
      if (positionals.length > 0) throw new CliUsageError('invite takes no arguments.');
      return {
        name: 'invite',
        email: values.email === undefined ? null : newEmailArgument(values.email),
      };
    case 'reset-link':
      if (values.email !== undefined) throw new CliUsageError('reset-link takes no options.');
      if (positionals.length !== 1) throw new CliUsageError('reset-link needs one e-mail address.');
      return { name: 'reset-link', email: emailArgument(positionals[0]) };
    case 'mfa-reset':
      if (values.email !== undefined) throw new CliUsageError('mfa-reset takes no options.');
      if (positionals.length !== 1) throw new CliUsageError('mfa-reset needs one e-mail address.');
      return { name: 'mfa-reset', email: emailArgument(positionals[0]) };
    case 'help':
    case '--help':
    case '-h':
      return { name: 'help' };
    default:
      throw new CliUsageError(name === undefined ? 'No command given.' : 'Unknown command.');
  }
}

/**
 * Runs one command and returns the exit code: 0 done, 1 failed (configuration, database, unknown
 * account), 2 wrong usage. `loadContext` reads the environment only after the arguments are valid.
 */
export async function runCli(
  argv: readonly string[],
  loadContext: () => CliContext,
  io: CliIo,
): Promise<number> {
  let command: CliCommand;
  try {
    command = parseCommand(argv);
  } catch (error) {
    if (!(error instanceof CliUsageError)) throw error;
    io.err(`${error.message}\n\n${CLI_USAGE}`);
    return 2;
  }
  if (command.name === 'help') {
    io.out(CLI_USAGE);
    return 0;
  }

  let context: CliContext;
  try {
    context = loadContext();
  } catch (error) {
    // Names variables and rules, never a value (ADR 0018).
    if (error instanceof ConfigError) {
      io.err(error.message);
      return 1;
    }
    throw error;
  }

  const dataSource = new DataSource(createDataSourceOptions(context.database));
  try {
    await dataSource.initialize();
    await assertSchemaUpToDate(dataSource);
    const audit = new AuditService(dataSource, context.clock);
    if (command.name === 'invite') {
      return await invite(command.email, dataSource, context, audit, io);
    }
    const userId = await userIdOf(command.email, dataSource);
    if (userId === null) {
      io.err('No account has this e-mail address.');
      return 1;
    }
    if (command.name === 'mfa-reset') return await mfaReset(userId, dataSource, audit, io);
    return await resetLink(userId, dataSource, context, audit, io);
  } catch (error) {
    // Driver messages can quote values (an address); only the kind of failure is printed.
    const detail = error instanceof SchemaNotUpToDateError ? error.message : errorName(error);
    io.err(`Failed: ${detail}`);
    return 1;
  } finally {
    if (dataSource.isInitialized) await dataSource.destroy();
  }
}

async function invite(
  email: string | null,
  dataSource: DataSource,
  context: CliContext,
  audit: AuditService,
  io: CliIo,
): Promise<number> {
  const [settings] = (await dataSource.query(
    'SELECT registration_mode FROM instance_settings WHERE id = 1',
  )) as { registration_mode: string }[];
  if (settings !== undefined && settings.registration_mode !== 'invite') {
    io.err(
      `Note: the registration mode is "${settings.registration_mode}". App invitations are meant for "invite"; in "closed" mode nobody can sign up with them.`,
    );
  }
  const invitations = new AppInvitationService(dataSource, context.clock, context, audit);
  const created = await invitations.create({ email, origin: 'cli' });
  io.out(created.link);
  io.err(
    `App invitation created${email === null ? '' : ' for one e-mail address'}; valid until ${created.expiresAt.toISOString()}. The link is shown only this once.`,
  );
  return 0;
}

async function userIdOf(email: string, dataSource: DataSource): Promise<string | null> {
  const [user] = (await dataSource.query(
    'SELECT id FROM app_user WHERE email = CAST($1 AS citext)',
    [email],
  )) as { id: string }[];
  return user?.id ?? null;
}

async function resetLink(
  userId: string,
  dataSource: DataSource,
  context: CliContext,
  audit: AuditService,
  io: CliIo,
): Promise<number> {
  const links = new PasswordResetLinks(dataSource, context.clock, context, audit);
  let created: CreatedResetLink;
  try {
    created = await links.create({ userId, origin: 'cli' });
  } catch (error) {
    if (!(error instanceof AccountWithoutPasswordError)) throw error;
    io.err(
      'This account signs in without a password, so there is nothing to reset. No link was created.',
    );
    return 1;
  }
  io.out(created.link);
  io.err(
    `Password reset link created; valid until ${created.expiresAt.toISOString()}, single use. The link is shown only this once.`,
  );
  return 0;
}

/**
 * For a user who lost the phone and the recovery codes. The password stays: whoever signs in next
 * still needs it, and sets up a new second factor where it is required.
 */
async function mfaReset(
  userId: string,
  dataSource: DataSource,
  audit: AuditService,
  io: CliIo,
): Promise<number> {
  const endedSessions = await dataSource.transaction(async (manager) => {
    await lockUser(userId, manager);
    if (!(await removeSecondFactor(userId, manager))) return null;
    const ended = await endSessionsOfUser(userId, manager);
    await audit.record(
      {
        action: 'auth.mfa.reset',
        target: { type: 'app_user', id: userId },
        meta: { origin: 'cli', endedSessions: ended },
      },
      manager,
    );
    return ended;
  });
  if (endedSessions === null) {
    io.err('This account has no second factor. Nothing was changed.');
    return 1;
  }
  io.err(
    `Second factor and recovery codes removed; ${endedSessions} ${endedSessions === 1 ? 'session' : 'sessions'} ended. The password is unchanged.`,
  );
  return 0;
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'unknown error';
}
