/**
 * Machine-readable error codes of the API. Responses carry a code, never a sentence; the web app
 * shows a translated text for each code (its translation keys arrive with the first API error
 * responses). The value of each code is its name.
 */
export const ErrorCode = Object.freeze({
  /** The request body or parameters failed validation. */
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  /** The resource does not exist or belongs to another household. */
  NOT_FOUND: 'NOT_FOUND',
  /** No valid session. */
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  /** The CSRF token or the request origin is invalid. */
  CSRF_INVALID: 'CSRF_INVALID',
  /** Too many attempts; try again later. */
  RATE_LIMITED: 'RATE_LIMITED',
  /**
   * The action is visible to the user but not permitted, e.g. a member without admin role renaming
   * the household (ADR 0011). Data of another household answers NOT_FOUND instead.
   */
  FORBIDDEN: 'FORBIDDEN',
  /** The request is malformed (e.g. invalid JSON) or not acceptable for another reason. */
  BAD_REQUEST: 'BAD_REQUEST',
  /** An unexpected error on the server; the response carries no details. */
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  /**
   * Sign-in failed. The same answer for an unknown e-mail address and a wrong password, so it does
   * not reveal whether an account exists.
   */
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  /**
   * 403: the password is right, but the administrator has deactivated the account (ADR 0030). A wrong
   * password answers INVALID_CREDENTIALS, so strangers do not learn it.
   */
  ACCOUNT_DEACTIVATED: 'ACCOUNT_DEACTIVATED',
  /** `POST /api/setup` after a user exists: the instance is already set up. */
  SETUP_ALREADY_COMPLETED: 'SETUP_ALREADY_COMPLETED',
  /**
   * Sign-up is not possible: the registration mode is `closed`, or `invite` and the request has no
   * invitation (ADR 0010).
   */
  REGISTRATION_CLOSED: 'REGISTRATION_CLOSED',
  /**
   * The invitation token is unknown, expired, already used or revoked; the four cases look the same.
   */
  INVITATION_INVALID: 'INVITATION_INVALID',
  /** The invitation is bound to another e-mail address than the one given. */
  INVITATION_EMAIL_MISMATCH: 'INVITATION_EMAIL_MISMATCH',
  /** Sign-up with an e-mail address that already has an account (A02). */
  EMAIL_TAKEN: 'EMAIL_TAKEN',
  /**
   * The password reset link is unknown, expired, already used or replaced by a newer one; the cases
   * look the same (A04 "Link expired").
   */
  RESET_TOKEN_INVALID: 'RESET_TOKEN_INVALID',
  /**
   * The change would leave a household with members but without an admin: the last admin cannot be
   * demoted, leave or be removed while others remain (S13, B22).
   */
  LAST_ADMIN: 'LAST_ADMIN',
  /**
   * The administrator of the instance cannot delete the account before passing the role on: nobody
   * could look after the instance any more (B26, ADR 0030).
   */
  LAST_INSTANCE_ADMIN: 'LAST_INSTANCE_ADMIN',
  /** Accepting a household invitation as someone who is already a member; the invitation stays usable. */
  ALREADY_MEMBER: 'ALREADY_MEMBER',
  /**
   * An invitation or the test mail could not be delivered (503); nothing was created or changed. The
   * server logs the cause, the answer carries none (ADR 0001).
   */
  MAIL_DELIVERY_FAILED: 'MAIL_DELIVERY_FAILED',
  /**
   * 409: the administrator asked for a test mail, but no mail server is set (S34). The same code is a
   * field error where a request with an address needs mail.
   */
  MAIL_DISABLED: 'MAIL_DISABLED',
  /**
   * The MFA endpoints found no pending sign-in: it ended after 10 minutes or 5 codes, or there was
   * none. The user signs in again with the password (ADR 0024).
   */
  MFA_SIGN_IN_EXPIRED: 'MFA_SIGN_IN_EXPIRED',
  /** Setting up a second factor that exists already; `…/replacement` changes the authenticator. */
  MFA_ALREADY_ENABLED: 'MFA_ALREADY_ENABLED',
  /** Changing a second factor the user does not have. */
  MFA_NOT_ENABLED: 'MFA_NOT_ENABLED',
  /** The administrator asked for a password link of a deactivated account (ADR 0030). */
  USER_DEACTIVATED: 'USER_DEACTIVATED',
  /** The administrator asked for a password link of an account without a password (ADR 0024). */
  USER_HAS_NO_PASSWORD: 'USER_HAS_NO_PASSWORD',
  /**
   * The role of the administrator cannot go to this user: unknown, the administrator already,
   * deactivated or without a confirmed second factor (B38, ADR 0030). The cases look the same.
   */
  TRANSFER_TARGET_INVALID: 'TRANSFER_TARGET_INVALID',
  /**
   * There is no new authenticator to confirm: none was started, it is older than one hour, or it was
   * confirmed meanwhile.
   */
  MFA_ENROLMENT_EXPIRED: 'MFA_ENROLMENT_EXPIRED',
  /**
   * The id from the device is taken: a `POST` repeated it with other values, by another user or in
   * another household (ADR 0017). The answer says nothing else.
   */
  ID_CONFLICT: 'ID_CONFLICT',
  /** The household has the largest number of accounts already; `params.limit` says how many. */
  ACCOUNT_LIMIT_REACHED: 'ACCOUNT_LIMIT_REACHED',
  /**
   * The account cannot be deleted while savings goals use it. The answer names and counts none: the
   * user may not be allowed to see the goals.
   */
  ACCOUNT_HAS_GOALS: 'ACCOUNT_HAS_GOALS',
  /** The household has the largest number of savings goals already; `params.limit` says how many. */
  GOAL_LIMIT_REACHED: 'GOAL_LIMIT_REACHED',
  /**
   * The booking belongs to a completed cycle of its savings goal: the amount, the type and the goal
   * stay, and it cannot be deleted (S04, S05).
   */
  CYCLE_COMPLETED: 'CYCLE_COMPLETED',
  /**
   * The deposit cannot be deleted, because some of it was withdrawn again. Also a field error
   * (`params.minCents`: what has to stay of it) when a deposit is lowered or moved.
   */
  DEPOSIT_ALREADY_WITHDRAWN: 'DEPOSIT_ALREADY_WITHDRAWN',
  /**
   * More than `MAX_SAVED_CENTS` would be saved, here after deleting a withdrawal. Also a field error
   * when a booking is created or edited.
   */
  SAVED_TOO_HIGH: 'SAVED_TOO_HIGH',
  /** “Undo” came too late for the goal: its cycle or its saved amount has changed since. */
  RESTORE_NOT_POSSIBLE: 'RESTORE_NOT_POSSIBLE',
  /** “Undo” came more than `params.minutes` (`BOOKING_RESTORE_MINUTES`) after the delete. */
  RESTORE_WINDOW_ENDED: 'RESTORE_WINDOW_ENDED',
  /** The savings goal has the largest number of active savings rates already; `params.limit`. */
  RATE_LIMIT_REACHED: 'RATE_LIMIT_REACHED',
  /** The savings rate has ended: it stays visible, but cannot be edited any more (B07). */
  RATE_ENDED: 'RATE_ENDED',
  /**
   * The export would hold more bookings than `EXPORT_MAX_BOOKINGS`: `params.limit` and the
   * `params.count` of the filter. Nothing was built; the user narrows the filter (B11).
   */
  EXPORT_TOO_LARGE: 'EXPORT_TOO_LARGE',
  /**
   * 503, with `Retry-After`: the API builds one PDF at a time, and another one did not finish while
   * the request waited. The user tries again in a moment (B11). CSV is not affected.
   */
  EXPORT_BUSY: 'EXPORT_BUSY',
  /** 409: the household has the largest number of persons already; `params.limit` says how many. */
  PERSONS_LIMIT_REACHED: 'PERSONS_LIMIT_REACHED',
  /**
   * The person is the user's own, linked to their account: its name is the account's name, and it
   * cannot be renamed or deleted (B32).
   */
  PERSON_IS_ACCOUNT_OWNER: 'PERSON_IS_ACCOUNT_OWNER',
  /**
   * 409: the person cannot be deleted while a holder of theirs, alone or as a couple, has an
   * exemption year. Holders without years go with the person.
   */
  PERSON_HAS_HOLDERS: 'PERSON_HAS_HOLDERS',
  /**
   * 422: the tax year cannot be chosen now: from `params.minTaxYear` (2009) to `params.maxTaxYear`
   * (the current year, the next one from 1 October; ADR 0027).
   */
  EXEMPTION_TAX_YEAR_OUT_OF_RANGE: 'EXEMPTION_TAX_YEAR_OUT_OF_RANGE',
  /** A person has an exemption year of this tax year already, alone or as a couple. */
  EXEMPTION_YEAR_EXISTS: 'EXEMPTION_YEAR_EXISTS',
  /**
   * Joint assessment is refused: the partner has an own exemption year of this tax year. Merging two
   * years comes later; the user deletes the other year first (B15, ADR 0027).
   */
  EXEMPTION_PARTNER_HAS_YEAR: 'EXEMPTION_PARTNER_HAS_YEAR',
  /**
   * 422: the orders of the year would exceed its allowance: `params.allowanceCents` and the
   * `params.distributedCents` the other orders (or all orders, for a change of the assessment or a
   * take-over) already have.
   */
  EXEMPTION_ALLOWANCE_EXCEEDED: 'EXEMPTION_ALLOWANCE_EXCEEDED',
  /**
   * The exemption year has orders: it cannot be deleted, and orders cannot be taken over into it.
   */
  EXEMPTION_YEAR_HAS_ORDERS: 'EXEMPTION_YEAR_HAS_ORDERS',
  /** The exemption year has an order at this bank already; a bank has one order per year. */
  EXEMPTION_BANK_TAKEN: 'EXEMPTION_BANK_TAKEN',
  /**
   * 422: the usages of the order would exceed its amount: `params.orderCents` and the
   * `params.usedCents` the other active usages of the order have already.
   */
  EXEMPTION_ORDER_EXCEEDED: 'EXEMPTION_ORDER_EXCEEDED',
  /** 422: an order cannot be lowered below its active usages, `params.usedCents`. */
  EXEMPTION_ORDER_BELOW_USAGE: 'EXEMPTION_ORDER_BELOW_USAGE',
  /** 409: the order has usages; it can be deleted once they are deleted. */
  EXEMPTION_ORDER_HAS_USAGES: 'EXEMPTION_ORDER_HAS_USAGES',
  /** 413: the uploaded image has more bytes than allowed, `params.maxMegabytes` (B27). */
  IMAGE_TOO_LARGE: 'IMAGE_TOO_LARGE',
  /**
   * 415: the content of the upload is no PNG, JPEG or WebP, or it is animated. The `Content-Type` and
   * the file name do not count.
   */
  IMAGE_TYPE_UNSUPPORTED: 'IMAGE_TYPE_UNSUPPORTED',
  /** 422: the uploaded image is wider or higher than `params.maxSide` pixels. */
  IMAGE_DIMENSIONS_TOO_LARGE: 'IMAGE_DIMENSIONS_TOO_LARGE',
  /** 422: the uploaded image is damaged or incomplete. */
  IMAGE_UNREADABLE: 'IMAGE_UNREADABLE',
  /**
   * 503, with `Retry-After`: the API converts one image at a time, and the others did not finish
   * while the request waited. The user tries again in a moment.
   */
  IMAGE_BUSY: 'IMAGE_BUSY',
  /** 409: this FinTrack has no keys for Web Push (`pushEnabled` of `GET /api/config`). */
  PUSH_DISABLED: 'PUSH_DISABLED',
} as const);

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

const codes: ReadonlySet<unknown> = new Set(Object.values(ErrorCode));

/** True if `value` is one of the known error codes, e.g. when reading an API error response. */
export function isErrorCode(value: unknown): value is ErrorCode {
  return codes.has(value);
}
