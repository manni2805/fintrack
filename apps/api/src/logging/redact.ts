/** Replacement for a masked value in the log. */
export const REDACTED = '[REDACTED]';

/**
 * Property names whose values never reach the log, matched anywhere in the name and in any case:
 * credentials and session data (`password`, `newPassword`, `resetToken`, `cookie`, `set-cookie`,
 * `authorization`, `pepper`, `secret`) and request bodies (`body`), which may hold personal data.
 */
const SENSITIVE_KEY = /password|passwd|secret|token|pepper|cookie|authorization|body/i;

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
        SENSITIVE_KEY.test(key) ? REDACTED : redact(item, ancestors),
      ]),
    );
  } finally {
    ancestors.delete(value);
  }
}
