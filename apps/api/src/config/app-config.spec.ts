import { createECDH } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  ConfigError,
  configWarnings,
  loadCliConfig,
  loadConfig,
  loadDatabaseConfig,
  mailboxAddress,
  type ReadFile,
} from './app-config.js';

// Test values only; none of them is a real secret.
const PEPPER = 'test-pepper-0123456789abcdefghijklmnopqrstuvwxyz';
const DB_PASSWORD = 'test-db-password-value';

const valid = (): Record<string, string | undefined> => ({
  NODE_ENV: 'production',
  APP_URL: 'https://fintrack.example.org',
  DATABASE_HOST: 'postgres',
  DATABASE_PASSWORD: DB_PASSWORD,
  PEPPER,
});

const noFiles: ReadFile = (path) => {
  throw Object.assign(new Error(`ENOENT: ${path}`), { code: 'ENOENT' });
};

const files =
  (contents: Record<string, string>): ReadFile =>
  (path) => {
    const content = contents[path];
    if (content === undefined) return noFiles(path);
    return content;
  };

/** Runs `load` and returns the ConfigError it throws. */
function configError(load: () => unknown): ConfigError {
  try {
    load();
  } catch (error) {
    if (error instanceof ConfigError) return error;
    throw error;
  }
  throw new Error('expected a ConfigError');
}

describe('loadConfig', () => {
  it('reads a minimal production configuration with defaults', () => {
    const config = loadConfig(valid(), noFiles);
    expect(config).toEqual({
      production: true,
      port: 3000,
      appOrigin: 'https://fintrack.example.org',
      database: {
        host: 'postgres',
        port: 5432,
        name: 'fintrack',
        user: 'fintrack',
        password: DB_PASSWORD,
      },
      pepper: { id: 1, value: PEPPER, previous: null },
      registrationMode: 'invite',
      householdInviteSignup: false,
      localMfa: 'optional',
      smtp: null,
      webPush: null,
      logLevel: 'info',
    });
  });

  it('reads every optional variable', () => {
    const config = loadConfig(
      {
        ...valid(),
        PORT: '8080',
        DATABASE_PORT: '5433',
        DATABASE_NAME: 'ft',
        DATABASE_USER: 'ft_app',
        REGISTRATION_MODE: 'closed',
        AUTH_LOCAL_MFA: 'required',
        HOUSEHOLD_INVITE_SIGNUP: 'true',
        LOG_LEVEL: 'debug',
        SMTP_HOST: 'mail.example.org',
        SMTP_PORT: '465',
        SMTP_TLS_MODE: 'implicit',
        SMTP_USER: 'fintrack',
        SMTP_PASSWORD: 'test-smtp-password',
        SMTP_FROM: 'FinTrack <fintrack@example.org>',
      },
      noFiles,
    );
    expect(config.port).toBe(8080);
    expect(config.database).toMatchObject({ port: 5433, name: 'ft', user: 'ft_app' });
    expect(config.registrationMode).toBe('closed');
    expect(config.localMfa).toBe('required');
    expect(config.householdInviteSignup).toBe(true);
    expect(config.logLevel).toBe('debug');
    expect(config.smtp).toEqual({
      host: 'mail.example.org',
      port: 465,
      tlsMode: 'implicit',
      user: 'fintrack',
      password: 'test-smtp-password',
      from: 'FinTrack <fintrack@example.org>',
    });
  });

  it('reads the SMTP password from SMTP_PASSWORD_FILE', () => {
    const config = loadConfig(
      {
        ...valid(),
        SMTP_HOST: 'mail.example.org',
        SMTP_FROM: 'fintrack@example.org',
        SMTP_USER: 'fintrack',
        SMTP_PASSWORD_FILE: '/run/secrets/smtp',
      },
      files({ '/run/secrets/smtp': 'test-smtp-password\n' }),
    );
    expect(config.smtp?.password).toBe('test-smtp-password');
  });

  it('defaults SMTP to port 587 with STARTTLS and no authentication', () => {
    const config = loadConfig(
      { ...valid(), SMTP_HOST: 'mailpit', SMTP_FROM: 'fintrack@example.org' },
      noFiles,
    );
    expect(config.smtp).toEqual({
      host: 'mailpit',
      port: 587,
      tlsMode: 'starttls',
      user: null,
      password: null,
      from: 'fintrack@example.org',
    });
  });

  it('reads secrets from *_FILE and strips the trailing line break', () => {
    const env = { ...valid(), DATABASE_PASSWORD: undefined, PEPPER: undefined };
    const config = loadConfig(
      { ...env, DATABASE_PASSWORD_FILE: '/run/secrets/db', PEPPER_FILE: '/run/secrets/pepper' },
      files({ '/run/secrets/db': `${DB_PASSWORD}\n`, '/run/secrets/pepper': `${PEPPER}\r\n` }),
    );
    expect(config.database.password).toBe(DB_PASSWORD);
    expect(config.pepper.value).toBe(PEPPER);
  });

  it('reads the pepper id and, during a rotation, the previous pepper', () => {
    const previous = 'previous-test-pepper-0123456789abcdefghijklmn';
    const config = loadConfig(
      {
        ...valid(),
        PEPPER_ID: '2',
        PEPPER_PREVIOUS_FILE: '/run/secrets/pepper_previous',
        PEPPER_PREVIOUS_ID: '1',
      },
      files({ '/run/secrets/pepper_previous': `${previous}\n` }),
    );
    expect(config.pepper).toEqual({ id: 2, value: PEPPER, previous: { id: 1, value: previous } });
  });

  it('treats empty values as unset', () => {
    const config = loadConfig({ ...valid(), LOG_LEVEL: '', SMTP_HOST: '' }, noFiles);
    expect(config.logLevel).toBe('info');
    expect(config.smtp).toBeNull();
  });

  it('allows http for APP_URL outside production', () => {
    const config = loadConfig(
      { ...valid(), NODE_ENV: 'development', APP_URL: 'http://localhost:4200' },
      noFiles,
    );
    expect(config.production).toBe(false);
    expect(config.appOrigin).toBe('http://localhost:4200');
  });

  it('accepts APP_URL with a trailing slash and keeps only the origin', () => {
    const config = loadConfig(
      { ...valid(), APP_URL: 'https://Fintrack.Example.org:8443/' },
      noFiles,
    );
    expect(config.appOrigin).toBe('https://fintrack.example.org:8443');
  });

  it.each([
    [{ APP_URL: undefined }, 'APP_URL is required'],
    [{ APP_URL: 'not a url' }, 'APP_URL must be an absolute http(s) URL'],
    [{ APP_URL: 'ftp://example.org' }, 'APP_URL must be an absolute http(s) URL'],
    [{ APP_URL: 'http://fintrack.example.org' }, 'APP_URL must use https in production'],
    [{ APP_URL: 'https://fintrack.example.org/app' }, 'APP_URL must not contain a path'],
    [{ APP_URL: 'https://fintrack.example.org/?a=1' }, 'APP_URL must not contain a path'],
    [{ APP_URL: 'https://user:pw@fintrack.example.org' }, 'APP_URL must not contain credentials'],
    [{ PORT: '0' }, 'PORT must be an integer between 1 and 65535'],
    [{ PORT: '3000abc' }, 'PORT must be an integer between 1 and 65535'],
    [{ DATABASE_HOST: undefined }, 'DATABASE_HOST is required'],
    [{ DATABASE_PORT: '70000' }, 'DATABASE_PORT must be an integer between 1 and 65535'],
    [{ DATABASE_PASSWORD: undefined }, 'DATABASE_PASSWORD or DATABASE_PASSWORD_FILE is required'],
    [{ PEPPER: undefined }, 'PEPPER or PEPPER_FILE is required'],
    [{ PEPPER: 'too-short' }, 'PEPPER must be at least 32 characters long'],
    [{ PEPPER_ID: '0' }, 'PEPPER_ID must be an integer between 1 and 32767'],
    [{ PEPPER_ID: 'v2' }, 'PEPPER_ID must be an integer between 1 and 32767'],
    // app_user.password_pepper_id is a smallint.
    [{ PEPPER_ID: '32768' }, 'PEPPER_ID must be an integer between 1 and 32767'],
    [
      { PEPPER_PREVIOUS: PEPPER.toUpperCase(), PEPPER_PREVIOUS_ID: '32768' },
      'PEPPER_PREVIOUS_ID must be an integer between 1 and 32767',
    ],
    [
      { PEPPER_PREVIOUS: PEPPER.toUpperCase() },
      'PEPPER_PREVIOUS and PEPPER_PREVIOUS_ID must be set together',
    ],
    [{ PEPPER_PREVIOUS_ID: '1' }, 'PEPPER_PREVIOUS and PEPPER_PREVIOUS_ID must be set together'],
    [
      { PEPPER_PREVIOUS: PEPPER.toUpperCase(), PEPPER_PREVIOUS_ID: '1' },
      'PEPPER_PREVIOUS_ID must differ from PEPPER_ID',
    ],
    [
      { PEPPER_ID: '2', PEPPER_PREVIOUS: PEPPER, PEPPER_PREVIOUS_ID: '1' },
      'PEPPER_PREVIOUS must differ from PEPPER',
    ],
    [
      { PEPPER_ID: '2', PEPPER_PREVIOUS: 'short', PEPPER_PREVIOUS_ID: '1' },
      'PEPPER_PREVIOUS must be at least 32 characters long',
    ],
    [{ REGISTRATION_MODE: 'everyone' }, 'REGISTRATION_MODE must be one of: open, invite, closed'],
    [{ AUTH_LOCAL_MFA: 'true' }, 'AUTH_LOCAL_MFA must be one of: optional, required'],
    [{ AUTH_LOCAL_MFA: 'Required' }, 'AUTH_LOCAL_MFA must be one of: optional, required'],
    [{ HOUSEHOLD_INVITE_SIGNUP: 'yes' }, 'HOUSEHOLD_INVITE_SIGNUP must be one of: true, false'],
    [{ HOUSEHOLD_INVITE_SIGNUP: 'TRUE' }, 'HOUSEHOLD_INVITE_SIGNUP must be one of: true, false'],
    [{ HOUSEHOLD_INVITE_SIGNUP: '1' }, 'HOUSEHOLD_INVITE_SIGNUP must be one of: true, false'],
    [{ LOG_LEVEL: 'loud' }, 'LOG_LEVEL must be one of: fatal, error, warn, info, debug, verbose'],
    [{ SMTP_FROM: 'a@example.org' }, 'SMTP_HOST is required when another SMTP_* variable is set'],
    [{ SMTP_HOST: 'mail' }, 'SMTP_FROM is required when SMTP_HOST is set'],
    [
      { SMTP_HOST: 'mail', SMTP_FROM: 'a@example.org', SMTP_USER: 'u' },
      'SMTP_USER and SMTP_PASSWORD must be set together',
    ],
    [
      { SMTP_HOST: 'mail', SMTP_FROM: 'a@example.org', SMTP_TLS_MODE: 'ssl' },
      'SMTP_TLS_MODE must be one of: starttls, implicit, none',
    ],
    [
      { SMTP_HOST: 'mail', SMTP_FROM: 'a@example.org\r\nBcc: x@example.org' },
      'SMTP_FROM must be a single line',
    ],
  ])('rejects %j: %s', (override, message) => {
    const error = configError(() => loadConfig({ ...valid(), ...override }, noFiles));
    expect(error.problems).toContain(message);
  });

  it.each([
    'not an address',
    'FinTrack <a@example.org',
    'a@example.org, b@example.org',
    '<>',
    'a b@example.org',
    'FinTrack <a@example.org> trailing',
    '"Quoted, Name" <a@example.org>',
  ])('rejects SMTP_FROM %j: not exactly one address', (from) => {
    const error = configError(() =>
      loadConfig({ ...valid(), SMTP_HOST: 'mail', SMTP_FROM: from }, noFiles),
    );
    expect(error.problems).toContain(
      'SMTP_FROM must be one address, e.g. fintrack@example.org or FinTrack <fintrack@example.org>',
    );
  });

  it.each(['fintrack@example.org', 'FinTrack <fintrack@example.org>', '<fintrack@example.org>'])(
    'accepts SMTP_FROM %j',
    (from) => {
      expect(
        loadConfig({ ...valid(), SMTP_HOST: 'mail', SMTP_FROM: from }, noFiles).smtp?.from,
      ).toBe(from);
    },
  );

  it('rejects a variable that is set both directly and as *_FILE', () => {
    const error = configError(() =>
      loadConfig({ ...valid(), PEPPER_FILE: '/run/secrets/pepper' }, files({})),
    );
    expect(error.problems).toContain('Set either PEPPER or PEPPER_FILE, not both');
  });

  it('names an unreadable *_FILE without its content', () => {
    const error = configError(() =>
      loadConfig({ ...valid(), PEPPER: undefined, PEPPER_FILE: '/run/secrets/missing' }, noFiles),
    );
    expect(error.problems).toContain('PEPPER_FILE: cannot read /run/secrets/missing (ENOENT)');
  });

  it('reports every problem at once in a readable message', () => {
    const error = configError(() => loadConfig({}, noFiles));
    expect(error.problems).toEqual([
      'APP_URL is required',
      'DATABASE_HOST is required',
      'DATABASE_PASSWORD or DATABASE_PASSWORD_FILE is required',
      'PEPPER or PEPPER_FILE is required',
    ]);
    expect(error.message).toBe(
      'Invalid configuration:\n' + error.problems.map((problem) => `  - ${problem}`).join('\n'),
    );
  });

  it('never puts a secret value into the error message', () => {
    const secretish = 'short-secret';
    const error = configError(() =>
      loadConfig(
        {
          ...valid(),
          PEPPER: secretish,
          APP_URL: `http://${secretish}.example.org`,
          SMTP_HOST: 'mail',
          SMTP_FROM: 'a@example.org',
          SMTP_PASSWORD: secretish,
        },
        noFiles,
      ),
    );
    expect(error.problems.length).toBeGreaterThan(0);
    expect(error.message).not.toContain(secretish);
  });
});

describe('the keys for Web Push', () => {
  /** A new pair for every run; no key is stored in the repository. */
  const pair = () => {
    const curve = createECDH('prime256v1');
    const publicKey = curve.generateKeys('base64url');
    const privateKey = Buffer.concat([Buffer.alloc(32), curve.getPrivateKey()]).subarray(-32);
    return { publicKey, privateKey: privateKey.toString('base64url') };
  };
  const { publicKey, privateKey } = pair();
  const vapid = (overrides: Record<string, string | undefined> = {}) => ({
    ...valid(),
    VAPID_PUBLIC_KEY: publicKey,
    VAPID_PRIVATE_KEY: privateKey,
    VAPID_SUBJECT: 'mailto:admin@example.org',
    ...overrides,
  });

  it('are read together', () => {
    expect(loadConfig(vapid(), noFiles).webPush).toEqual({
      publicKey,
      privateKey,
      subject: 'mailto:admin@example.org',
    });
    const https = vapid({ VAPID_SUBJECT: 'https://fintrack.example.org/contact' });
    expect(loadConfig(https, noFiles).webPush?.subject).toBe(
      'https://fintrack.example.org/contact',
    );
  });

  it('are off when all are empty, also with an empty secret file', () => {
    const env = vapid({
      VAPID_PUBLIC_KEY: '',
      VAPID_PRIVATE_KEY: undefined,
      VAPID_PRIVATE_KEY_FILE: '/run/secrets/vapid',
      VAPID_SUBJECT: '',
    });
    expect(loadConfig(env, files({ '/run/secrets/vapid': '\n' })).webPush).toBeNull();
  });

  it('reads the private key from a file', () => {
    const env = vapid({
      VAPID_PRIVATE_KEY: undefined,
      VAPID_PRIVATE_KEY_FILE: '/run/secrets/vapid',
    });
    const config = loadConfig(env, files({ '/run/secrets/vapid': `${privateKey}\n` }));
    expect(config.webPush?.privateKey).toBe(privateKey);
  });

  it.each(['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT'])('need %s', (name) => {
    expect(configError(() => loadConfig(vapid({ [name]: '' }), noFiles)).problems).toEqual([
      'VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT must be set together',
    ]);
  });

  it.each([
    ['VAPID_PUBLIC_KEY', 'short', 'VAPID_PUBLIC_KEY must be 65 bytes'],
    ['VAPID_PUBLIC_KEY', `${publicKey}=`, 'VAPID_PUBLIC_KEY must be 65 bytes'],
    ['VAPID_PUBLIC_KEY', pair().publicKey, 'VAPID_PUBLIC_KEY does not belong to'],
    ['VAPID_PRIVATE_KEY', 'short', 'VAPID_PRIVATE_KEY must be a P-256 key'],
    ['VAPID_PRIVATE_KEY', 'A'.repeat(43), 'VAPID_PRIVATE_KEY must be a P-256 key'],
    ['VAPID_SUBJECT', 'admin@example.org', 'VAPID_SUBJECT must be'],
    ['VAPID_SUBJECT', 'mailto:', 'VAPID_SUBJECT must be'],
    ['VAPID_SUBJECT', 'mailto:a@example.org,b@example.org', 'VAPID_SUBJECT must be'],
    ['VAPID_SUBJECT', 'http://example.org', 'VAPID_SUBJECT must be'],
    ['VAPID_SUBJECT', 'https://user:pass@example.org', 'VAPID_SUBJECT must be'],
  ])('refuse %s=%s without repeating the private key', (name, value, problem) => {
    const error = configError(() => loadConfig(vapid({ [name]: value }), noFiles));
    expect(error.problems).toEqual([expect.stringContaining(problem)]);
    expect(error.message).not.toContain(privateKey);
  });
});

describe('loadDatabaseConfig', () => {
  it('needs only the DATABASE_* variables', () => {
    expect(
      loadDatabaseConfig({ DATABASE_HOST: 'db', DATABASE_PASSWORD: DB_PASSWORD }, noFiles),
    ).toEqual({
      host: 'db',
      port: 5432,
      name: 'fintrack',
      user: 'fintrack',
      password: DB_PASSWORD,
    });
  });

  it('fails without a host and password', () => {
    expect(configError(() => loadDatabaseConfig({}, noFiles)).problems).toEqual([
      'DATABASE_HOST is required',
      'DATABASE_PASSWORD or DATABASE_PASSWORD_FILE is required',
    ]);
  });
});

describe('configWarnings', () => {
  const smtp = { SMTP_HOST: 'relay.internal', SMTP_FROM: 'FinTrack <fintrack@example.org>' };

  it('warns about SMTP without TLS, naming no value', () => {
    const warnings = configWarnings(
      loadConfig({ ...valid(), ...smtp, SMTP_TLS_MODE: 'none' }, noFiles),
    );
    expect(warnings).toEqual([
      'SMTP_TLS_MODE=none: mail is sent without TLS. Use it only for a relay on the same host or a trusted local network.',
    ]);
    expect(warnings.join()).not.toContain('relay.internal');
  });

  it.each([{}, smtp, { ...smtp, SMTP_TLS_MODE: 'implicit' }])('has no warning for %j', (env) => {
    expect(configWarnings(loadConfig({ ...valid(), ...env }, noFiles))).toEqual([]);
  });
});

describe('loadCliConfig', () => {
  it('needs the DATABASE_* variables and APP_URL, not the pepper', () => {
    expect(
      loadCliConfig(
        {
          NODE_ENV: 'production',
          APP_URL: 'https://fintrack.example.org',
          DATABASE_HOST: 'db',
          DATABASE_PASSWORD_FILE: '/run/secrets/db_password',
        },
        files({ '/run/secrets/db_password': `${DB_PASSWORD}\n` }),
      ),
    ).toEqual({
      appOrigin: 'https://fintrack.example.org',
      database: {
        host: 'db',
        port: 5432,
        name: 'fintrack',
        user: 'fintrack',
        password: DB_PASSWORD,
      },
    });
  });

  it('applies the rules of APP_URL and names no value', () => {
    const error = configError(() =>
      loadCliConfig(
        {
          NODE_ENV: 'production',
          APP_URL: 'http://fintrack.example.org/app',
          DATABASE_PASSWORD: DB_PASSWORD,
        },
        noFiles,
      ),
    );
    expect(error.problems).toEqual([
      'APP_URL must use https in production',
      'APP_URL must not contain a path',
      'DATABASE_HOST is required',
    ]);
    expect(error.message).not.toContain(DB_PASSWORD);
  });
});

describe('mailboxAddress', () => {
  it.each(['fintrack@example.org', 'FinTrack <fintrack@example.org>', '<fintrack@example.org>'])(
    'is the address without the name: %s',
    (sender) => {
      expect(mailboxAddress(sender)).toBe('fintrack@example.org');
    },
  );
});
