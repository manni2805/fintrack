import { createHash } from 'node:crypto';
import { isIPv4, isIPv6 } from 'node:net';

/** A fixed-window limit: at most `limit` hits per `windowMs`, counted per subject. */
export interface RateLimit {
  /** Stable name; part of the counter key and of the audit event. */
  readonly name: string;
  readonly limit: number;
  readonly windowMs: number;
}

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

/**
 * The limits of the authentication slice (ADR 0012, ADR 0020), on top of the global limit of 300
 * requests per minute per address. Counters live in `rate_limit_counter`.
 *
 * Sign-in is a progressive delay, never a lock-out (ADR 0012: no account denial of service):
 * - per address: 20 attempts per 15 minutes, whatever the account;
 * - per account and address: 5 per minute, then 10 per 15 minutes – a guesser waits longer and
 *   longer, while the owner signing in from another address is not affected;
 * - per account from all addresses together: 100 per hour, which bounds distributed guessing.
 *   One address can make at most 4 × 20 = 80 attempts an hour, so it can never reach this limit
 *   and lock the owner out.
 * The account is the normalised e-mail address as typed, whether an account exists or not, so the
 * answer does not reveal it. A successful sign-in clears the account's counters.
 */
export const RATE_LIMITS = {
  /** `GET /api/auth/csrf` when it creates a pre-session (reading the token of a session is free). */
  preSessionIp: { name: 'preSession.ip', limit: 30, windowMs: 15 * MINUTE },
  /** `POST /api/auth/login` per client address, whatever the account. */
  signInIp: { name: 'signIn.ip', limit: 20, windowMs: 15 * MINUTE },
  /** `POST /api/auth/login` per account and client address, in growing tiers. */
  signInAccountIp: [
    { name: 'signIn.accountIp.1m', limit: 5, windowMs: MINUTE },
    { name: 'signIn.accountIp.15m', limit: 10, windowMs: 15 * MINUTE },
  ],
  /** `POST /api/auth/login` per account from all addresses together. */
  signInAccount: { name: 'signIn.account.1h', limit: 100, windowMs: 60 * MINUTE },
  /** `POST /api/auth/mfa/verify` per client address, whatever the account. */
  mfaVerifyIp: { name: 'mfaVerify.ip', limit: 20, windowMs: 15 * MINUTE },
  /**
   * Codes of the second factor per account, from all addresses, sign-ins and changes together: an
   * attacker who knows the password could otherwise try codes from many addresses. The price: they
   * can keep the owner from using the authenticator (arc42, chapter 11). Recovery codes are exempt
   * for that reason (`MfaCodeLimiter`). A right code clears it.
   */
  mfaVerifyAccount: { name: 'mfaVerify.account', limit: 5, windowMs: 15 * MINUTE },
  /**
   * The same per day (from 0:00 UTC), against guessing for weeks. Only wrong codes use it up, and
   * nothing clears it (`MfaCodeLimiter`).
   */
  mfaVerifyAccountDay: { name: 'mfaVerify.account.1d', limit: 30, windowMs: DAY },
  /**
   * Recovery codes for changes of the second factor and the deletion of the account, per account and
   * client address. A second layer:
   * `passwordChangeIp`, counted before, allows the same number.
   */
  mfaRecoveryAccountIp: { name: 'mfaRecovery.accountIp', limit: 20, windowMs: 15 * MINUTE },
  /**
   * Starting and confirming the set-up of an authenticator per account: bounds the load. Guessing
   * gains nothing, because whoever confirms has just been given the secret.
   */
  mfaEnrolmentAccount: { name: 'mfaEnrolment.account', limit: 20, windowMs: 15 * MINUTE },
  /** `POST /api/setup` per client address. */
  setupIp: { name: 'setup.ip', limit: 10, windowMs: 15 * MINUTE },
  /**
   * `POST /api/auth/register` per client address. Sign-up answers `EMAIL_TAKEN` for an address
   * with an account (A02), so this limit also bounds how fast one address can probe addresses.
   */
  signUpIp: { name: 'signUp.ip', limit: 10, windowMs: 15 * MINUTE },
  /**
   * `POST /api/invitations/preview` per client address. A token cannot be guessed (256 bits); the
   * limit bounds the load and probing of known links.
   */
  invitationPreviewIp: { name: 'invitationPreview.ip', limit: 30, windowMs: 15 * MINUTE },
  /**
   * `POST /api/auth/password/reset` per client address. The account is known only from a valid
   * token, which cannot be guessed, so there is no per-account limit.
   */
  passwordResetIp: { name: 'passwordReset.ip', limit: 10, windowMs: 15 * MINUTE },
  /** `POST /api/auth/password/forgot` per client address, counted before the account. */
  passwordForgotIp: { name: 'passwordForgot.ip', limit: 10, windowMs: 15 * MINUTE },
  /**
   * `POST /api/auth/password/forgot` per normalised e-mail address as typed, whether an account
   * exists or not (so the answer reveals nothing): bounds the mails one address can receive and how
   * often its newest link can be replaced.
   */
  passwordForgotAccount: { name: 'passwordForgot.account', limit: 3, windowMs: 60 * MINUTE },
  /**
   * Giving the current password again (`PUT /api/auth/password`, the changes of the second factor and
   * the deletion of the account) per client address, counted before the account.
   */
  passwordChangeIp: { name: 'passwordChange.ip', limit: 20, windowMs: 15 * MINUTE },
  /**
   * The same per account, for all of these endpoints together: bounds guessing the current password
   * with a stolen session. Every attempt counts; a right password clears it.
   */
  passwordChangeAccount: { name: 'passwordChange.account', limit: 5, windowMs: 15 * MINUTE },
  /** `DELETE /api/me/sessions[/:publicId]` per account. */
  sessionEndAccount: { name: 'sessionEnd.account', limit: 30, windowMs: 15 * MINUTE },
  /** `POST /api/invitations/accept` per account; every attempt counts. */
  invitationAcceptAccount: { name: 'invitationAccept.account', limit: 20, windowMs: 15 * MINUTE },
  /** `POST /api/admin/invitations` per account (B35), apart from the invitations to households. */
  adminInvitationAccount: { name: 'adminInvitation.account', limit: 20, windowMs: 15 * MINUTE },
  /** `POST /api/admin/test-mail` per account (S34); every attempt counts, also a failed one. */
  adminTestMailAccount: { name: 'adminTestMail.account', limit: 5, windowMs: 60 * MINUTE },
  /** `POST /api/push/subscription` per account: a device registers once per sign-in. */
  pushSubscriptionAccount: { name: 'pushSubscription.account', limit: 30, windowMs: 15 * MINUTE },
  /** `POST /api/notifications/test` per account (S19); every attempt counts. */
  pushTestAccount: { name: 'pushTest.account', limit: 5, windowMs: 15 * MINUTE },
  /** Creating and renewing household invitations per account, together (B20, B21). */
  householdInvitationAccount: {
    name: 'householdInvitation.account',
    limit: 20,
    windowMs: 15 * MINUTE,
  },
  /**
   * Invitation mails (create and renew of e-mail invitations) per normalised recipient address,
   * from every household together: FinTrack cannot be used to flood an address with mail.
   */
  householdInvitationRecipient: {
    name: 'householdInvitation.recipient',
    limit: 5,
    windowMs: 60 * MINUTE,
  },
  /**
   * Invitation mails of the whole instance (subject `instance`): with open registration anyone can
   * create an account and household and send mails with text they chose (household and admin
   * name) from the instance's address; this bounds how many leave per hour.
   */
  householdInvitationInstance: {
    name: 'householdInvitation.instance',
    limit: 50,
    windowMs: 60 * MINUTE,
  },
  /**
   * `GET /api/households/:hid/bookings/export` per account: a PDF of 10,000 bookings takes
   * seconds of CPU and a few hundred MB, so a user can start a few in a row but not flood the
   * instance (B11).
   */
  bookingExportAccount: [
    { name: 'bookingExport.account.1m', limit: 10, windowMs: MINUTE },
    { name: 'bookingExport.account.1h', limit: 60, windowMs: 60 * MINUTE },
  ],
  /** The same per client address, from every account together. */
  bookingExportIp: { name: 'bookingExport.ip', limit: 30, windowMs: 15 * MINUTE },
  /**
   * `PUT /api/households/:hid/bank-logos/:bankKey` per account, from every household: decoding an
   * image is expensive. Enough to give every bank of the catalogue a logo and to try some again.
   */
  bankLogoUploadAccount: { name: 'bankLogoUpload.account', limit: 30, windowMs: 15 * MINUTE },
} as const satisfies Record<string, RateLimit | readonly RateLimit[]>;

/** Windows older than this are over for every limit and are deleted by the clean-up. */
export const LONGEST_WINDOW_MS = Math.max(
  ...Object.values(RATE_LIMITS)
    .flat()
    .map((limit: RateLimit) => limit.windowMs),
);

/** Start of the fixed window that contains `now`: a multiple of the window length since the epoch. */
export function windowStart(now: Date, windowMs: number): Date {
  return new Date(Math.floor(now.getTime() / windowMs) * windowMs);
}

/** Seconds until the window ends, rounded up, at least 1 (the `Retry-After` value). */
export function retryAfterSeconds(now: Date, start: Date, windowMs: number): number {
  return Math.max(1, Math.ceil((start.getTime() + windowMs - now.getTime()) / 1000));
}

/**
 * The counter key: SHA-256 of limiter name and subject (client address or normalised e-mail
 * address), so the table holds neither (data model: rate_limit_counter).
 */
export function counterKey(name: string, subject: string): Buffer {
  return createHash('sha256').update(`${name}\u0000${subject}`).digest();
}

/**
 * The subject of a per-address limit: an IPv4 address as it is (also when IPv4-mapped), an IPv6
 * address reduced to its /64 prefix – one IPv6 client usually owns a whole /64 and could
 * otherwise start over with every address of it. The audit log keeps the full address.
 */
export function addressSubject(ip: string): string {
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  if (mapped?.[1] !== undefined) return mapped[1];
  if (isIPv4(ip) || !isIPv6(ip)) return ip;
  const [head = '', tail = ''] = ip.toLowerCase().split('::');
  const headGroups = head === '' ? [] : head.split(':');
  const tailGroups = ip.includes('::') ? (tail === '' ? [] : tail.split(':')) : [];
  const groups = ip.includes('::')
    ? [
        ...headGroups,
        ...Array<string>(8 - headGroups.length - tailGroups.length).fill('0'),
        ...tailGroups,
      ]
    : headGroups;
  return `${groups
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ''))
    .join(':')}::/64`;
}
