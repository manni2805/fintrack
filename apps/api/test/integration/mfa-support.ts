import type { NestExpressApplication } from '@nestjs/platform-express';
import { DataSource } from 'typeorm';
import { SecondFactorService } from '../../src/auth/mfa/second-factor.service.js';
import { totp } from '../../src/auth/mfa/totp.js';
import type { TestClock } from './support.js';

const CODE_PERIOD_MS = 30 * 1000;

/** The bytes behind a base32 secret, as an authenticator app reads them. */
export function secretBytes(secret: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = [...secret]
    .map((char) => alphabet.indexOf(char).toString(2).padStart(5, '0'))
    .join('');
  const bytes = bits.match(/.{8}/g) ?? [];
  return Buffer.from(bytes.map((byte) => parseInt(byte, 2)));
}

/** The authenticator app and the printed recovery codes of a test user. */
export interface Authenticator {
  recoveryCodes: string[];
  /** The code the app shows now. */
  code(): string;
  /** Six digits that are no accepted code now. */
  wrongCode(): string;
}

/** An authenticator app that was given `secret`, with the clock of the test. */
export function authenticatorApp(
  secret: string,
  clock: TestClock,
  recoveryCodes: string[] = [],
): Authenticator {
  const bytes = secretBytes(secret);
  const codeAt = (offset: number) =>
    totp(bytes, new Date(clock.now().getTime() + offset * CODE_PERIOD_MS));
  return {
    recoveryCodes,
    code: () => codeAt(0),
    wrongCode: () => {
      const accepted = new Set([-1, 0, 1].map(codeAt));
      for (let candidate = 0; ; candidate += 1) {
        const code = String(candidate).padStart(6, '0');
        if (!accepted.has(code)) return code;
      }
    },
  };
}

/**
 * Gives a user a confirmed second factor, as the enrolment does. The code of the enrolment is used
 * up, so the clock moves on to the next one.
 */
export async function enrolAuthenticator(
  app: NestExpressApplication,
  clock: TestClock,
  user: { id: string; email: string },
): Promise<Authenticator> {
  const factors = app.get(SecondFactorService);
  const result = await app.get(DataSource).transaction(async (manager) => {
    const enrolment = await factors.beginEnrolment(user, manager);
    if (enrolment === null) throw new Error('The user already has a second factor');
    const code = authenticatorApp(enrolment.secret, clock).code();
    const confirmed = await factors.confirmEnrolment(user.id, code, manager);
    if (!confirmed.ok) throw new Error(confirmed.reason);
    return { secret: enrolment.secret, recoveryCodes: confirmed.recoveryCodes };
  });
  clock.advance(CODE_PERIOD_MS);
  return authenticatorApp(result.secret, clock, result.recoveryCodes);
}
