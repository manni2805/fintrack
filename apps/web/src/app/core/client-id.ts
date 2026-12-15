/** Unix time in milliseconds takes the first 48 bits of a UUID v7. */
const TIME_HEX_DIGITS = 12;

/**
 * An id for something created on this device: a UUID v7 (RFC 9562) of the time `now` and 74 random
 * bits. A form makes it once when it opens, so the same request can be sent again after a lost answer
 * without creating a second record (ADR 0017). The server refuses a time more than 24 hours away
 * from its own (`CLIENT_ID_OUT_OF_WINDOW`).
 *
 * Not `crypto.randomUUID()`: that is version 4, and it is missing without HTTPS.
 */
export function clientId(now: Date): string {
  const random = new DataView(crypto.getRandomValues(new Uint8Array(10)).buffer);
  random.setUint8(0, (random.getUint8(0) & 0x0f) | 0x70); // version 7
  random.setUint8(2, (random.getUint8(2) & 0x3f) | 0x80); // variant 10
  const time = now.getTime().toString(16).padStart(TIME_HEX_DIGITS, '0');
  const rest = Array.from({ length: random.byteLength }, (_, i) =>
    random.getUint8(i).toString(16).padStart(2, '0'),
  ).join('');
  return (time + rest).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}
