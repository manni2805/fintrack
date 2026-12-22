import { describe, expect, it } from 'vitest';
import { loadConfig } from '../config/app-config.js';
import { CLI_USAGE, CliUsageError, parseCommand, runCli } from './run-cli.js';

describe('parseCommand', () => {
  it('reads invite with and without an address', () => {
    expect(parseCommand(['invite'])).toEqual({ name: 'invite', email: null });
    expect(parseCommand(['invite', '--email', ' Erika@Example.org '])).toEqual({
      name: 'invite',
      email: 'Erika@Example.org',
    });
    expect(parseCommand(['invite', '--email=erika@example.org'])).toEqual({
      name: 'invite',
      email: 'erika@example.org',
    });
  });

  it('reads reset-link with one address, normalised to NFC', () => {
    expect(parseCommand(['reset-link', 'josé@example.org'])).toEqual({
      name: 'reset-link',
      email: 'josé@example.org',
    });
  });

  it('reads mfa-reset with one address', () => {
    expect(parseCommand(['mfa-reset', ' erika@example.org '])).toEqual({
      name: 'mfa-reset',
      email: 'erika@example.org',
    });
  });

  it('reads make-admin with one address', () => {
    expect(parseCommand(['make-admin', ' erika@example.org '])).toEqual({
      name: 'make-admin',
      email: 'erika@example.org',
    });
  });

  it('refuses an invitation for an address that the sign-up would refuse', () => {
    for (const email of [
      'vic\u2003tim@example.org',
      'erika@exam\u200Bple.org',
      '"a b"@example.org',
    ]) {
      expect(() => parseCommand(['invite', '--email', email])).toThrow(
        new CliUsageError('Not a valid e-mail address.'),
      );
    }
  });

  it('still reaches an account that was stored with such an address', () => {
    const email = '"a b"@example.org';
    expect(parseCommand(['reset-link', email])).toEqual({ name: 'reset-link', email });
    expect(parseCommand(['mfa-reset', email])).toEqual({ name: 'mfa-reset', email });
  });

  it('reads help', () => {
    expect(parseCommand(['help'])).toEqual({ name: 'help' });
    expect(parseCommand(['--help'])).toEqual({ name: 'help' });
  });

  it.each([
    [[], 'No command given.'],
    [['delete-user', 'erika@example.org'], 'Unknown command.'],
    [['make-admin'], 'make-admin needs one e-mail address.'],
    [['make-admin', '--email', 'a@example.org'], 'make-admin takes no options.'],
    [['make-admin', 'not-an-address'], 'Not a valid e-mail address.'],
    [['invite', 'erika@example.org'], 'invite takes no arguments.'],
    [['invite', '--email'], 'Unknown or incomplete option.'],
    [['invite', '--email', 'not-an-address'], 'Not a valid e-mail address.'],
    [['invite', '--email', `${'a'.repeat(250)}@example.org`], 'Not a valid e-mail address.'],
    [['invite', '--admin'], 'Unknown or incomplete option.'],
    [['reset-link'], 'reset-link needs one e-mail address.'],
    [['reset-link', 'a@example.org', 'b@example.org'], 'reset-link needs one e-mail address.'],
    [['reset-link', '--email', 'a@example.org'], 'reset-link takes no options.'],
    [['reset-link', '   '], 'Not a valid e-mail address.'],
    [['vapid-keys', 'x'], 'vapid-keys takes no arguments.'],
    [['mfa-reset'], 'mfa-reset needs one e-mail address.'],
    [['mfa-reset', '--email', 'a@example.org'], 'mfa-reset takes no options.'],
    [['mfa-reset', 'not-an-address'], 'Not a valid e-mail address.'],
  ])('rejects %j: %s', (argv, message) => {
    expect(() => parseCommand(argv)).toThrow(new CliUsageError(message));
  });
});

describe('runCli', () => {
  const io = () => {
    const out: string[] = [];
    const err: string[] = [];
    return {
      out,
      err,
      io: { out: (text: string) => out.push(text), err: (text: string) => err.push(text) },
    };
  };

  it('answers wrong usage with exit code 2 and the usage on stderr, before reading the environment', async () => {
    const { out, err, io: streams } = io();
    const code = await runCli(
      ['invite', '--email', 'nope'],
      () => {
        throw new Error('the environment must not be read');
      },
      streams,
    );
    expect(code).toBe(2);
    expect(out).toEqual([]);
    expect(err.join('\n')).toContain('Not a valid e-mail address.');
    expect(err.join('\n')).toContain(CLI_USAGE);
  });

  it('prints a new key pair for Web Push that the configuration accepts, without reading it', async () => {
    const { out, err, io: streams } = io();
    const notNeeded = () => {
      throw new Error('not needed');
    };
    expect(await runCli(['vapid-keys'], notNeeded, streams)).toBe(0);
    expect(await runCli(['vapid-keys'], notNeeded, streams)).toBe(0);
    const [first, second] = out.map((text) =>
      Object.fromEntries(text.split('\n').map((line) => line.split('='))),
    ) as [Record<string, string>, Record<string, string>];
    const { webPush } = loadConfig({
      APP_URL: 'https://fintrack.example.org',
      DATABASE_HOST: 'postgres',
      DATABASE_PASSWORD: 'test-db-password-value',
      PEPPER: 'test-pepper-0123456789abcdefghijklmnopqrstuvwxyz',
      VAPID_SUBJECT: 'mailto:admin@example.org',
      ...first,
    });
    expect(webPush?.publicKey).toBe(first['VAPID_PUBLIC_KEY']);
    expect(second['VAPID_PRIVATE_KEY']).not.toBe(first['VAPID_PRIVATE_KEY']);
    expect(err.join('\n')).not.toContain(first['VAPID_PRIVATE_KEY']);
  });

  it('prints the usage on stdout for help', async () => {
    const { out, err, io: streams } = io();
    expect(
      await runCli(
        ['help'],
        () => {
          throw new Error('not needed');
        },
        streams,
      ),
    ).toBe(0);
    expect(out).toEqual([CLI_USAGE]);
    expect(err).toEqual([]);
  });
});
