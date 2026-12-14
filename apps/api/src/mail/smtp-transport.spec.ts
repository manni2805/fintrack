import { describe, expect, it } from 'vitest';
import type { SmtpConfig } from '../config/app-config.js';
import { assertSingleLine, smtpTransportOptions } from './smtp-transport.js';

// Test values only; none of them is a real secret.
const base: SmtpConfig = {
  host: 'mail.example.test',
  port: 587,
  tlsMode: 'starttls',
  user: null,
  password: null,
  from: 'FinTrack <fintrack@example.test>',
};

describe('smtpTransportOptions (ADR 0001)', () => {
  it('requires STARTTLS in starttls mode: no plain-text fallback', () => {
    const options = smtpTransportOptions(base);
    expect(options).toMatchObject({
      host: 'mail.example.test',
      port: 587,
      secure: false,
      requireTLS: true,
      ignoreTLS: false,
    });
    expect(options.opportunisticTLS).not.toBe(true);
  });

  it('uses TLS from the first byte in implicit mode', () => {
    expect(smtpTransportOptions({ ...base, tlsMode: 'implicit', port: 465 })).toMatchObject({
      port: 465,
      secure: true,
      requireTLS: false,
    });
  });

  it('never upgrades in none mode (a local relay such as Mailpit)', () => {
    expect(smtpTransportOptions({ ...base, tlsMode: 'none', port: 1025 })).toMatchObject({
      secure: false,
      requireTLS: false,
      ignoreTLS: true,
    });
  });

  it('verifies the certificate and asks for TLS 1.2 or newer whenever TLS is used', () => {
    for (const tlsMode of ['starttls', 'implicit'] as const) {
      expect(smtpTransportOptions({ ...base, tlsMode }).tls).toEqual({
        rejectUnauthorized: true,
        minVersion: 'TLSv1.2',
      });
    }
  });

  it('authenticates only with user and password', () => {
    expect(smtpTransportOptions(base).auth).toBeUndefined();
    expect(
      smtpTransportOptions({ ...base, user: 'fintrack', password: 'test-smtp-password' }).auth,
    ).toEqual({ user: 'fintrack', pass: 'test-smtp-password' });
  });

  it('bounds every wait, so a stuck server cannot hold a request for minutes', () => {
    const options = smtpTransportOptions(base);
    expect(options.connectionTimeout).toBe(10_000);
    expect(options.greetingTimeout).toBe(10_000);
    expect(options.socketTimeout).toBe(20_000);
  });

  it('turns off the library logger, which would write addresses and message parts', () => {
    const options = smtpTransportOptions(base);
    expect(options.logger).toBe(false);
    expect(options.debug).toBe(false);
  });
});

describe('assertSingleLine', () => {
  it.each(['a\r\nBcc: x@example.test', 'a\nb', 'a\rb', 'a\u2028b'])('refuses %j', (value) => {
    expect(() => assertSingleLine('subject', value)).toThrow('subject must be a single line');
  });

  it('accepts a single line', () => {
    expect(() => assertSingleLine('subject', 'Reset your password')).not.toThrow();
  });
});
