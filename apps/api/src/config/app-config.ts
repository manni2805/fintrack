import { createECDH } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  LOCAL_MFA_POLICIES,
  type LocalMfaPolicy,
  REGISTRATION_MODES,
  type RegistrationMode,
} from '@fintrack/shared';

/**
 * Configuration of the API, read once from environment variables at startup (ADR 0018). Every
 * variable `X` can instead be read from the file named by `X_FILE` (Docker secrets). Invalid
 * configuration stops the process with a list of problems; the list never contains a value.
 */

export { REGISTRATION_MODES, type RegistrationMode };

export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'verbose'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

/**
 * `starttls`: plain connection upgraded with STARTTLS, required (usually port 587); `implicit`: TLS
 * from the first byte (usually port 465); `none`: no TLS, only for a local relay such as Mailpit.
 */
export const SMTP_TLS_MODES = ['starttls', 'implicit', 'none'] as const;
export type SmtpTlsMode = (typeof SMTP_TLS_MODES)[number];

export interface DatabaseConfig {
  host: string;
  port: number;
  name: string;
  user: string;
  password: string;
}

export interface SmtpConfig {
  host: string;
  port: number;
  tlsMode: SmtpTlsMode;
  user: string | null;
  password: string | null;
  from: string;
}

/** The keys that identify this FinTrack to the push services (VAPID, RFC 8292; ADR 0031). */
export interface WebPushConfig {
  /** Uncompressed P-256 point, 65 bytes, base64url. Browsers get it, so it is no secret. */
  publicKey: string;
  /** 32 bytes, base64url. Never logged or shown. */
  privateKey: string;
  /** Whom a push service can contact: `mailto:` or `https:`. */
  subject: string;
}

export interface Pepper {
  /** Recorded with every password hash, so a hash can name the pepper it was made with. */
  id: number;
  value: string;
}

/**
 * The pepper for password hashing (rule 8). During a rotation the previous pepper is still accepted
 * for verifying; it is removed once every hash uses the current one.
 */
export interface PepperConfig extends Pepper {
  previous: Pepper | null;
}

/** The ids of the peppers that still work: the current one and, during a rotation, the previous. */
export const knownPepperIds = ({ id, previous }: PepperConfig): number[] =>
  previous === null ? [id] : [id, previous.id];

export interface AppConfig {
  /** `NODE_ENV=production` (set in the Docker image). */
  production: boolean;
  port: number;
  /** Origin of `APP_URL` (scheme, host, port), e.g. `https://fintrack.example.org`. */
  appOrigin: string;
  database: DatabaseConfig;
  /** Read and validated now; used for password hashing by the authentication slice. */
  pepper: PepperConfig;
  /** Initial registration mode; the database value wins once it exists. */
  registrationMode: RegistrationMode;
  /**
   * Initial value of the instance setting: may a household invitation create a new account while
   * the registration mode is `invite` or `closed`? No effect in `open`. The database value wins once
   * it exists.
   */
  householdInviteSignup: boolean;
  /**
   * Whether accounts with a password need a second factor (ADR 0024). Not an initial value: it applies
   * from every start on and is never stored. Read it through `MfaPolicyService`.
   */
  localMfa: LocalMfaPolicy;
  /** `null` when no SMTP server is configured (decision E1): mail is enabled iff SMTP_HOST is set. */
  smtp: SmtpConfig | null;
  /** `null` without VAPID keys: Web Push is off and nothing is sent to a push service. */
  webPush: WebPushConfig | null;
  logLevel: LogLevel;
}

export type Env = Readonly<Record<string, string | undefined>>;
export type ReadFile = (path: string) => string;

/** Injection token of the validated `AppConfig`. */
export const APP_CONFIG = Symbol('APP_CONFIG');

export const MIN_PEPPER_LENGTH = 32;
const MAX_PEPPER_LENGTH = 1024;
/** `app_user.password_pepper_id` is a `smallint`. */
const MAX_PEPPER_ID = 32_767;

export class ConfigError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`Invalid configuration:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
    this.name = 'ConfigError';
  }
}

const readUtf8: ReadFile = (path) => readFileSync(path, 'utf8');

/** Reads variables, collects problems; never stores a value in a problem text. */
class Reader {
  readonly problems: string[] = [];

  constructor(
    private readonly env: Env,
    private readonly readFile: ReadFile,
  ) {}

  /** The value of `name` or the content of `name_FILE`; `undefined` if neither is set. */
  optional(name: string): string | undefined {
    const direct = this.env[name] || undefined;
    const file = this.env[`${name}_FILE`] || undefined;
    if (direct !== undefined && file !== undefined) {
      this.problems.push(`Set either ${name} or ${name}_FILE, not both`);
      return undefined;
    }
    if (file === undefined) return direct;
    try {
      return this.readFile(file).replace(/[\r\n]+$/, '') || undefined;
    } catch (error) {
      const code = (error as { code?: unknown }).code;
      this.problems.push(
        `${name}_FILE: cannot read ${file}${typeof code === 'string' ? ` (${code})` : ''}`,
      );
      return undefined;
    }
  }

  required(name: string, secret = false): string {
    const value = this.optional(name);
    if (value === undefined && !this.problems.some((p) => p.includes(`${name}_FILE`))) {
      this.problems.push(secret ? `${name} or ${name}_FILE is required` : `${name} is required`);
    }
    return value ?? '';
  }

  port(name: string, fallback: number): number {
    const value = this.optional(name);
    if (value === undefined) return fallback;
    const port = /^\d+$/.test(value) ? Number(value) : NaN;
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      this.problems.push(`${name} must be an integer between 1 and 65535`);
      return fallback;
    }
    return port;
  }

  oneOf<T extends string>(name: string, allowed: readonly T[], fallback: T): T {
    const value = this.optional(name);
    if (value === undefined) return fallback;
    if (!(allowed as readonly string[]).includes(value)) {
      this.problems.push(`${name} must be one of: ${allowed.join(', ')}`);
      return fallback;
    }
    return value as T;
  }
}

function readDatabase(reader: Reader): DatabaseConfig {
  return {
    host: reader.required('DATABASE_HOST'),
    port: reader.port('DATABASE_PORT', 5432),
    name: reader.optional('DATABASE_NAME') ?? 'fintrack',
    user: reader.optional('DATABASE_USER') ?? 'fintrack',
    password: reader.required('DATABASE_PASSWORD', true),
  };
}

/** `APP_URL` must be an origin: links and the `Origin` check are built from it. */
function readAppOrigin(reader: Reader, production: boolean): string {
  const value = reader.required('APP_URL');
  if (value === '') return '';
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    reader.problems.push('APP_URL must be an absolute http(s) URL');
    return '';
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    reader.problems.push('APP_URL must be an absolute http(s) URL');
  } else if (production && url.protocol !== 'https:') {
    reader.problems.push('APP_URL must use https in production');
  }
  if (url.username !== '' || url.password !== '') {
    reader.problems.push('APP_URL must not contain credentials');
  }
  if (url.pathname !== '/' || url.search !== '' || url.hash !== '') {
    reader.problems.push('APP_URL must not contain a path');
  }
  return url.origin;
}

function checkPepperValue(reader: Reader, name: string, value: string): void {
  if (value !== '' && value.length < MIN_PEPPER_LENGTH) {
    reader.problems.push(`${name} must be at least ${MIN_PEPPER_LENGTH} characters long`);
  }
  if (value.length > MAX_PEPPER_LENGTH) {
    reader.problems.push(`${name} must be at most ${MAX_PEPPER_LENGTH} characters long`);
  }
}

function readPepperId(
  reader: Reader,
  name: string,
  fallback: number | undefined,
): number | undefined {
  const value = reader.optional(name);
  if (value === undefined) return fallback;
  const id = /^\d+$/.test(value) ? Number(value) : NaN;
  if (!Number.isInteger(id) || id < 1 || id > MAX_PEPPER_ID) {
    reader.problems.push(`${name} must be an integer between 1 and ${MAX_PEPPER_ID}`);
    return fallback;
  }
  return id;
}

function readPepper(reader: Reader): PepperConfig {
  const value = reader.required('PEPPER', true);
  checkPepperValue(reader, 'PEPPER', value);
  const id = readPepperId(reader, 'PEPPER_ID', 1) ?? 1;

  const previousValue = reader.optional('PEPPER_PREVIOUS');
  const previousId = readPepperId(reader, 'PEPPER_PREVIOUS_ID', undefined);
  const hasPreviousId =
    previousId !== undefined || reader.problems.some((p) => p.startsWith('PEPPER_PREVIOUS_ID'));
  if ((previousValue === undefined) !== !hasPreviousId) {
    reader.problems.push('PEPPER_PREVIOUS and PEPPER_PREVIOUS_ID must be set together');
    return { id, value, previous: null };
  }
  if (previousValue === undefined || previousId === undefined) return { id, value, previous: null };

  checkPepperValue(reader, 'PEPPER_PREVIOUS', previousValue);
  if (previousId === id) reader.problems.push('PEPPER_PREVIOUS_ID must differ from PEPPER_ID');
  if (previousValue === value) reader.problems.push('PEPPER_PREVIOUS must differ from PEPPER');
  return { id, value, previous: { id: previousId, value: previousValue } };
}

/** One address without spaces, quotes, angle brackets or commas: `local@domain`. */
const ADDRESS = /^[^\s<>@",;]+@[^\s<>@",;]+$/;
/** A display name without characters that would start another address or a quoted part. */
const DISPLAY_NAME = /^[^<>@",;\r\n]+$/;

/**
 * Whether `value` is exactly one sender: `fintrack@example.org` or
 * `FinTrack <fintrack@example.org>`. Lists, groups and quoted names are refused, so the
 * header holds what the self-hoster meant and nothing more (ADR 0001).
 */
export function isMailbox(value: string): boolean {
  const named = /^(.*?)\s*<([^<>]*)>$/.exec(value);
  if (named === null) return ADDRESS.test(value);
  const [, name = '', address = ''] = named;
  return (name === '' || DISPLAY_NAME.test(name)) && ADDRESS.test(address);
}

/** The address of a sender that `isMailbox` accepts, without the name in front of it. */
export const mailboxAddress = (mailbox: string): string =>
  /<([^<>]*)>$/.exec(mailbox)?.[1] ?? mailbox;

function readSmtp(reader: Reader): SmtpConfig | null {
  const host = reader.optional('SMTP_HOST');
  const port = reader.port('SMTP_PORT', 587);
  const tlsMode = reader.oneOf('SMTP_TLS_MODE', SMTP_TLS_MODES, 'starttls');
  const user = reader.optional('SMTP_USER') ?? null;
  const password = reader.optional('SMTP_PASSWORD') ?? null;
  const from = reader.optional('SMTP_FROM');

  if (host === undefined) {
    const others = ['SMTP_PORT', 'SMTP_TLS_MODE', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM'];
    if (others.some((name) => reader.optional(name) !== undefined)) {
      reader.problems.push('SMTP_HOST is required when another SMTP_* variable is set');
    }
    return null;
  }
  if (from === undefined) {
    reader.problems.push('SMTP_FROM is required when SMTP_HOST is set');
  } else if (/[\r\n]/.test(from)) {
    reader.problems.push('SMTP_FROM must be a single line');
  } else if (!isMailbox(from)) {
    reader.problems.push(
      'SMTP_FROM must be one address, e.g. fintrack@example.org or FinTrack <fintrack@example.org>',
    );
  }
  if ((user === null) !== (password === null)) {
    reader.problems.push('SMTP_USER and SMTP_PASSWORD must be set together');
  }
  return { host, port, tlsMode, user, password, from: from ?? '' };
}

const BASE64URL = /^[A-Za-z0-9_-]+$/;

/** The bytes of an unpadded base64url value, or `null` if it is not one of `length` bytes. */
function base64urlBytes(value: string, length: number): Buffer | null {
  if (!BASE64URL.test(value)) return null;
  const bytes = Buffer.from(value, 'base64url');
  return bytes.length === length && bytes.toString('base64url') === value ? bytes : null;
}

/** The public key of a private P-256 key, base64url, or `null` if it is no private key. */
function vapidPublicKeyOf(privateKey: Buffer): string | null {
  const curve = createECDH('prime256v1');
  try {
    curve.setPrivateKey(privateKey);
  } catch {
    return null;
  }
  return curve.getPublicKey('base64url');
}

/** `mailto:` with one address, or an `https` address without credentials. */
function isVapidSubject(value: string): boolean {
  if (/[\s"\\]/.test(value)) return false;
  if (value.startsWith('mailto:')) return ADDRESS.test(value.slice('mailto:'.length));
  if (!value.startsWith('https://') || !URL.canParse(value)) return false;
  const { username, password } = new URL(value);
  return username === '' && password === '';
}

/** All three or none; the public key must belong to the private one (ADR 0031). */
function readWebPush(reader: Reader): WebPushConfig | null {
  const before = reader.problems.length;
  const publicKey = reader.optional('VAPID_PUBLIC_KEY');
  const privateKey = reader.optional('VAPID_PRIVATE_KEY');
  const subject = reader.optional('VAPID_SUBJECT');
  if (reader.problems.length > before) return null;
  if (publicKey === undefined && privateKey === undefined && subject === undefined) return null;
  if (publicKey === undefined || privateKey === undefined || subject === undefined) {
    reader.problems.push(
      'VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT must be set together',
    );
    return null;
  }
  const publicBytes = base64urlBytes(publicKey, 65);
  if (publicBytes === null) {
    reader.problems.push('VAPID_PUBLIC_KEY must be 65 bytes in base64url (87 characters)');
  }
  const privateBytes = base64urlBytes(privateKey, 32);
  const derived = privateBytes === null ? null : vapidPublicKeyOf(privateBytes);
  if (derived === null) {
    reader.problems.push('VAPID_PRIVATE_KEY must be a P-256 key of 32 bytes in base64url');
  } else if (publicBytes !== null && derived !== publicKey) {
    reader.problems.push('VAPID_PUBLIC_KEY does not belong to VAPID_PRIVATE_KEY');
  }
  if (!isVapidSubject(subject)) {
    reader.problems.push('VAPID_SUBJECT must be a mailto: address or an https: URL');
  }
  return { publicKey, privateKey, subject };
}

/** Reads and validates the whole configuration; throws a `ConfigError` listing every problem. */
export function loadConfig(env: Env, readFile: ReadFile = readUtf8): AppConfig {
  const reader = new Reader(env, readFile);
  const production = env['NODE_ENV'] === 'production';
  const config: AppConfig = {
    production,
    port: reader.port('PORT', 3000),
    appOrigin: readAppOrigin(reader, production),
    database: readDatabase(reader),
    pepper: readPepper(reader),
    registrationMode: reader.oneOf('REGISTRATION_MODE', REGISTRATION_MODES, 'invite'),
    householdInviteSignup:
      reader.oneOf('HOUSEHOLD_INVITE_SIGNUP', ['true', 'false'], 'false') === 'true',
    localMfa: reader.oneOf('AUTH_LOCAL_MFA', LOCAL_MFA_POLICIES, 'optional'),
    smtp: readSmtp(reader),
    webPush: readWebPush(reader),
    logLevel: reader.oneOf('LOG_LEVEL', LOG_LEVELS, 'info'),
  };
  if (reader.problems.length > 0) throw new ConfigError(reader.problems);
  return config;
}

/**
 * Settings that are valid but weaken security; logged as warnings at start, without values.
 */
export function configWarnings(config: AppConfig): string[] {
  const warnings: string[] = [];
  if (config.smtp?.tlsMode === 'none') {
    warnings.push(
      'SMTP_TLS_MODE=none: mail is sent without TLS. Use it only for a relay on the same host or a trusted local network.',
    );
  }
  return warnings;
}

/** What the CLI (`node dist/cli.js`) needs: the database and `APP_URL` for its links. */
export interface CliConfig {
  appOrigin: string;
  database: DatabaseConfig;
}

/**
 * Only `APP_URL` and the `DATABASE_*` variables, with the same rules as `loadConfig`: for the CLI,
 * which creates links but never hashes a password, so it does not need the pepper.
 */
export function loadCliConfig(env: Env, readFile: ReadFile = readUtf8): CliConfig {
  const reader = new Reader(env, readFile);
  const config: CliConfig = {
    appOrigin: readAppOrigin(reader, env['NODE_ENV'] === 'production'),
    database: readDatabase(reader),
  };
  if (reader.problems.length > 0) throw new ConfigError(reader.problems);
  return config;
}

/** Only the `DATABASE_*` variables: for the migration command, which needs nothing else. */
export function loadDatabaseConfig(env: Env, readFile: ReadFile = readUtf8): DatabaseConfig {
  const reader = new Reader(env, readFile);
  const database = readDatabase(reader);
  if (reader.problems.length > 0) throw new ConfigError(reader.problems);
  return database;
}
