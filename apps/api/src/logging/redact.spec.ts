import { describe, expect, it } from 'vitest';
import { REDACTED, redactSensitive } from './redact.js';

describe('redactSensitive', () => {
  it.each([
    'cookie',
    'Cookie',
    'set-cookie',
    'authorization',
    'Authorization',
    'password',
    'newPassword',
    'password_hash',
    'token',
    'resetToken',
    'csrf-token',
    'pepper',
    'PEPPER_FILE',
    'secret',
    'clientSecret',
    'body',
    'requestBody',
    'session',
    'sessionId',
    'session_id',
    'email',
    'newEmail',
    'e-mail',
    'iban',
    'IBAN',
    'amount',
    'amountCents',
    'balance',
    'balanceCents',
    'balanceUpdatedAt',
    'savedCents',
    'targetCents',
    'note',
    'bookingNote',
    'notes',
    'ip',
    'clientIp',
    'ipAddress',
    'x-real-ip',
    'forwarded',
    'x-forwarded-for',
    'key',
    'apiKey',
    'api_key',
    'privateKey',
    'credential',
    'credentials',
    'hash',
    'passwordHash',
    'tokenHash',
    'code',
    'codes',
    'recoveryCode',
    'recoveryCodes',
    'recovery_code',
    'totpCode',
    'otpauthUri',
    'otpauth_uri',
  ])('masks the property %s', (key) => {
    expect(redactSensitive({ [key]: 'value' })).toEqual({ [key]: REDACTED });
  });

  it.each([
    'method',
    'route',
    'status',
    'durationMs',
    'errorName',
    'sqlState',
    'stack',
    'description',
    'notebook',
    'denoted',
    'zip',
    'recipe',
    'monkey',
    'keyboard',
    'errorCode',
    'statusCode',
    'languageCode',
    'footprint',
  ])('keeps the harmless property %s', (key) => {
    expect(redactSensitive({ [key]: 'value' })).toEqual({ [key]: 'value' });
  });

  it('masks at any depth, also inside arrays', () => {
    expect(
      redactSensitive({
        method: 'POST',
        headers: { accept: 'application/json', cookie: 'a=b' },
        items: [{ token: 't', name: 'kept' }],
      }),
    ).toEqual({
      method: 'POST',
      headers: { accept: 'application/json', cookie: REDACTED },
      items: [{ token: REDACTED, name: 'kept' }],
    });
  });

  it('masks a whole object below a sensitive key', () => {
    expect(redactSensitive({ body: { name: 'x', amount: 1 } })).toEqual({ body: REDACTED });
  });

  it('does not change the logged value', () => {
    const value = { cookie: 'a=b', nested: { password: 'p' } };
    redactSensitive(value);
    expect(value).toEqual({ cookie: 'a=b', nested: { password: 'p' } });
  });

  it('leaves strings, numbers, errors and null as they are', () => {
    const error = new Error('boom');
    expect(redactSensitive('text')).toBe('text');
    expect(redactSensitive(42)).toBe(42);
    expect(redactSensitive(error)).toBe(error);
    expect(redactSensitive(null)).toBeNull();
  });

  it('survives circular references', () => {
    const value: Record<string, unknown> = { name: 'x' };
    value['self'] = value;
    expect(redactSensitive(value)).toEqual({ name: 'x', self: '[Circular]' });
  });
});
