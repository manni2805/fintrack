import { createECDH } from 'node:crypto';
import { parseArgs } from 'node:util';
import { isEmail } from 'class-validator';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import {
  AccountDeactivatedError,
  AccountWithoutPasswordError,
  type CreatedResetLink,
  PasswordResetLinks,
} from '../auth/password/password-reset-links.js';
import { SecondFactorReset } from '../auth/mfa/second-factor-reset.service.js';
import type { Clock } from '../common/clock.js';
import { ConfigError, type DatabaseConfig } from '../config/app-config.js';
import { createDataSourceOptions } from '../database/data-source-options.js';
import { SchemaMismatchError, assertSchemaUpToDate } from '../database/migrate.js';
import { InvitationRevocation } from '../households/invitation-revocation.service.js';
import { MembershipEnding } from '../households/membership-ending.service.js';
import { isNewEmail, normalizeEmail } from '../identity/email.js';
import { AdministratorRole } from '../instance/administrator-role.service.js';
import { AppInvitationService } from '../invitations/app-invitation.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';

/**
 * Admin commands of the API image (ADR 0001, ADR 0010, ADR 0030): `node dist/cli.js <command>`, run in the
 * `api` container with `docker compose exec api …`. No HTTP: whoever can run a command in the
 * container is the instance's operator. A command prints its result on stdout and everything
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
  '  make-admin <email>          Make an account the administrator, if nobody can sign in as the',
  '                              administrator any more. Signs the previous one out and activates',
  '                              the account if it is deactivated.',
  '  vapid-keys                  Generate the keys for Web Push and print them once. Needs no',
  '                              database and changes nothing. The private key is a secret.',
  '  help                        Show this text.',
].join('\n');

const UNKNOWN_ACCOUNT = 'No account has this e-mail address.';

/** Longest e-mail address accepted, as in the API's DTOs. */
const EMAIL_MAX_LENGTH = 254;

export type CliCommand =
  | { name: 'invite'; email: string | null }
  | { name: 'reset-link' | 'mfa-reset' | 'make-admin'; email: string }
  | { name: 'vapid-keys' }
  | { name: 'help' };

export interface CliIo {
  /** stdout: only the link, the generated keys or the help text. */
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
    case 'mfa-reset':
    case 'make-admin':
      if (values.email !== undefined) throw new CliUsageError(`${name} takes no options.`);
      if (positionals.length !== 1) throw new CliUsageError(`${name} needs one e-mail address.`);
      return { name, email: emailArgument(positionals[0]) };
    case 'vapid-keys':
      if (values.email !== undefined || positionals.length > 0) {
        throw new CliUsageError('vapid-keys takes no arguments.');
      }
      return { name: 'vapid-keys' };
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
  if (command.name === 'vapid-keys') return vapidKeys(io);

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
    if (command.name === 'make-admin') {
      const notifications = new NotificationsService(context.clock);
      const memberships = new MembershipEnding(
        new InvitationRevocation(audit, context.clock),
        audit,
        notifications,
      );
      const role = new AdministratorRole(
        dataSource,
        memberships,
        notifications,
        audit,
        context.clock,
      );
      return await makeAdmin(userId, role, io);
    }
    if (userId === null) {
      io.err(UNKNOWN_ACCOUNT);
      return 1;
    }
    if (command.name === 'mfa-reset') return await mfaReset(userId, dataSource, audit, io);
    return await resetLink(userId, dataSource, context, audit, io);
  } catch (error) {
    // Driver messages can quote values (an address); only the kind of failure is printed.
    const detail = error instanceof SchemaMismatchError ? error.message : errorName(error);
    io.err(`Failed: ${detail}`);
    return 1;
  } finally {
    if (dataSource.isInitialized) await dataSource.destroy();
  }
}

/**
 * A new key pair for Web Push (ADR 0031), as the lines of the two variables. It needs no
 * configuration, because the operator runs it before there is one.
 */
function vapidKeys(io: CliIo): number {
  const curve = createECDH('prime256v1');
  const publicKey = curve.generateKeys('base64url');
  // Without leading zeros the key can be shorter than 32 bytes.
  const privateKey = Buffer.concat([Buffer.alloc(32), curve.getPrivateKey()]).subarray(-32);
  io.out(`VAPID_PUBLIC_KEY=${publicKey}\nVAPID_PRIVATE_KEY=${privateKey.toString('base64url')}`);
  io.err(
    'Keep the private key secret and do not change the keys later: every device would have to turn notifications on again. They are shown only this once.',
  );
  return 0;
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
    if (error instanceof AccountDeactivatedError) {
      io.err(
        'This account is deactivated, so it cannot sign in. The administrator can activate it in FinTrack. No link was created.',
      );
      return 1;
    }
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

async function mfaReset(
  userId: string,
  dataSource: DataSource,
  audit: AuditService,
  io: CliIo,
): Promise<number> {
  const endedSessions = await dataSource.transaction((manager) =>
    new SecondFactorReset(audit).reset(userId, { origin: 'cli' }, manager),
  );
  if (endedSessions === null) {
    io.err('This account has no second factor. Nothing was changed.');
    return 1;
  }
  io.err(
    `Second factor and recovery codes removed; ${endedSessions} ${endedSessions === 1 ? 'session' : 'sessions'} ended. The password is unchanged.`,
  );
  return 0;
}

/** For an instance whose administrator is gone or locked out (ADR 0030). */
async function makeAdmin(
  userId: string | null,
  role: AdministratorRole,
  io: CliIo,
): Promise<number> {
  const transfer = await role.transferByOperator(userId);
  switch (transfer.result) {
    case 'notSetUp':
      io.err(
        'This FinTrack is not set up yet: open it in the browser, the first account becomes the administrator. Nothing was changed.',
      );
      return 1;
    case 'unknownAccount':
      io.err(UNKNOWN_ACCOUNT);
      return 1;
    case 'alreadyAdministrator':
      io.err('This account is the administrator already. Nothing was changed.');
      return 1;
    case 'transferred':
      io.err(
        `This account is the administrator now. The previous administrator was signed out: ${transfer.endedSessions} ${transfer.endedSessions === 1 ? 'session' : 'sessions'} ended.`,
      );
      if (transfer.activated) io.err('The account was deactivated and is active again.');
      if (!transfer.hasSecondFactor) {
        io.err(
          'Note: this account has no second factor. The administrator should set up two-factor sign-in in the profile.',
        );
      }
      return 0;
  }
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'unknown error';
}
