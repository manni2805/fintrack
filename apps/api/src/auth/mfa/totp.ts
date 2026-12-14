import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { base32 } from './base32.js';

/**
 * Time-based one-time passwords (RFC 6238) with the values every authenticator app supports:
 * SHA-1, 6 digits, 30 seconds, a secret of 160 bits (ADR 0024). SHA-1 is not a weakness here:
 * HMAC does not rely on collision resistance.
 */
export const TOTP_SECRET_BYTES = 20;
const DIGITS = 6;
const PERIOD_SECONDS = 30;
/** Accepts the code just before and after the current one: clocks and typing are not exact. */
const WINDOW = 1;
const ISSUER = 'FinTrack';

export function newTotpSecret(): Buffer {
  return randomBytes(TOTP_SECRET_BYTES);
}

/** The 30-second step a moment belongs to. */
export function stepAt(now: Date): number {
  return Math.floor(now.getTime() / 1000 / PERIOD_SECONDS);
}

/** The code for a counter (RFC 4226). */
export function hotp(secret: Buffer, counter: number): string {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', secret).update(message).digest();
  const offset = digest.readUInt8(digest.length - 1) & 0x0f;
  const number = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(number % 10 ** DIGITS).padStart(DIGITS, '0');
}

/** The code an authenticator app shows at `now`. */
export function totp(secret: Buffer, now: Date): string {
  return hotp(secret, stepAt(now));
}

/** Whether the text has the form of a code of an authenticator app. */
export function looksLikeTotp(code: string): boolean {
  return /^[0-9]{6}$/.test(code);
}

/**
 * The step whose code this is, or `null`. Only steps after `lastStep` count, so a code works once.
 * The caller must still store the step with a conditional UPDATE: two requests can get here at once.
 */
export function acceptedStep(
  secret: Buffer,
  code: string,
  now: Date,
  lastStep: number | null,
): number | null {
  if (!looksLikeTotp(code)) return null;
  const given = Buffer.from(code, 'ascii');
  const current = stepAt(now);
  let accepted: number | null = null;
  // No early exit: the time does not tell which step matched.
  for (let step = current - WINDOW; step <= current + WINDOW; step += 1) {
    const matches = timingSafeEqual(given, Buffer.from(hotp(secret, step), 'ascii'));
    if (matches && (lastStep === null || step > lastStep)) accepted = step;
  }
  return accepted;
}

/** The URI behind the QR code (Key URI format of the authenticator apps). */
export function otpauthUri(secret: Buffer, email: string): string {
  const label = `${ISSUER}:${encodeURIComponent(email)}`;
  return (
    `otpauth://totp/${label}?secret=${base32(secret)}&issuer=${ISSUER}` +
    `&algorithm=SHA1&digits=${DIGITS}&period=${PERIOD_SECONDS}`
  );
}
