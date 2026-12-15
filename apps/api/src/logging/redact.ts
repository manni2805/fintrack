/** Replacement for a masked value in the log. */
export const REDACTED = '[REDACTED]';

/**
 * Property names whose values never reach the log (ADR 0019), matched anywhere in the name and in
 * any case: credentials and session data (`newPassword`, `passwordHash`, `resetToken`, `set-cookie`,
 * `sessionId`, `credentials`), everything about the second factor (`recoveryCodes`, `totpSecret`,
 * `otpauthUri`), personal and financial data (`newEmail`, `iban`, `amountCents`,
 * `balanceUpdatedAt`),
 * forwarding headers and request bodies, which may hold any of them.
 */
const SENSITIVE_SUBSTRING =
  /password|passwd|secret|token|pepper|cookie|authorization|session|credential|hash|recovery|totp|otpauth|e-?mail|iban|amount|balance|cents|forwarded|body/i;

/**
 * Short names matched only as a whole word of the property name (`clientIp`, `x-real-ip`,
 * `apiKey`, `api_key`, `bookingNote`), so that `description`, `zip`, `monkey` or `notebook`
 * stay readable.
 */
const SENSITIVE_WORDS: ReadonlySet<string> = new Set(['ip', 'key', 'apikey', 'note', 'notes']);

/**
 * Names matched only as a whole: a `code` in a request is a one-time or recovery code, while
 * `errorCode` and `statusCode` must stay readable.
 */
const SENSITIVE_NAMES: ReadonlySet<string> = new Set(['code', 'codes']);

/** Words of a property name: split at non-alphanumerics and camelCase boundaries. */
const wordsOf = (key: string): string[] =>
  key
    .split(/[^A-Za-z0-9]+|(?<=[a-z0-9])(?=[A-Z])/)
    .filter((word) => word !== '')
    .map((word) => word.toLowerCase());

/** True if the value of a property with this name must be masked. */
export function isSensitiveKey(key: string): boolean {
  return (
    SENSITIVE_SUBSTRING.test(key) ||
    SENSITIVE_NAMES.has(key.toLowerCase()) ||
    wordsOf(key).some((word) => SENSITIVE_WORDS.has(word))
  );
}

const isPlainObject = (value: object): value is Record<string, unknown> => {
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

/**
 * A copy of `value` with every sensitive property masked, at any depth. Strings, numbers and
 * errors are returned as they are: never interpolate secrets or personal data into a message.
 */
export function redactSensitive(value: unknown): unknown {
  return redact(value, new Set());
}

function redact(value: unknown, ancestors: Set<object>): unknown {
  if (value === null || typeof value !== 'object' || value instanceof Error) return value;
  if (ancestors.has(value)) return '[Circular]';
  if (!Array.isArray(value) && !isPlainObject(value)) return value;

  ancestors.add(value);
  try {
    if (Array.isArray(value)) return value.map((item: unknown) => redact(item, ancestors));
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        isSensitiveKey(key) ? REDACTED : redact(item, ancestors),
      ]),
    );
  } finally {
    ancestors.delete(value);
  }
}
