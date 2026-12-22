const BASE64URL = /^[A-Za-z0-9_-]+$/;

/**
 * The bytes of an unpadded base64url value, or `null` if it is not the one way to write exactly
 * `length` bytes.
 */
export function base64urlBytes(value: string, length: number): Buffer | null {
  if (!BASE64URL.test(value)) return null;
  const bytes = Buffer.from(value, 'base64url');
  return bytes.length === length && bytes.toString('base64url') === value ? bytes : null;
}
