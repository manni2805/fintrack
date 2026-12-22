import {
  type ECDH,
  createDecipheriv,
  createPublicKey,
  hkdfSync,
  verify as verifySignature,
} from 'node:crypto';

/**
 * Decrypts a message as a browser does (RFC 8291 with `aes128gcm` of RFC 8188, one record). Written
 * from the RFCs and not with the library that encrypts; the test vector of RFC 8291 proves it.
 */
export function decryptPush(message: Buffer, device: { keys: ECDH; auth: Buffer }): Buffer {
  const salt = message.subarray(0, 16);
  const recordSize = message.readUInt32BE(16);
  const senderKey = message.subarray(21, 21 + message.readUInt8(20));
  const record = message.subarray(21 + senderKey.length);
  if (record.length > recordSize) throw new Error('More than one record');
  const hkdf = (secret: Buffer, saltOf: Buffer, info: Buffer, length: number) =>
    Buffer.from(hkdfSync('sha256', secret, saltOf, info, length));
  const secret = hkdf(
    device.keys.computeSecret(senderKey),
    device.auth,
    Buffer.concat([Buffer.from('WebPush: info\0'), device.keys.getPublicKey(), senderKey]),
    32,
  );
  const key = hkdf(secret, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(secret, salt, Buffer.from('Content-Encoding: nonce\0'), 12);
  const decipher = createDecipheriv('aes-128-gcm', key, nonce);
  decipher.setAuthTag(record.subarray(-16));
  const plain = Buffer.concat([decipher.update(record.subarray(0, -16)), decipher.final()]);
  // The last record ends with 0x02 and zeros.
  const end = plain.lastIndexOf(2);
  if (plain.subarray(end + 1).some((byte) => byte !== 0)) throw new Error('No end of the record');
  return plain.subarray(0, end);
}

/** The claims of the `Authorization` header, once its signature was checked (RFC 8292). */
export function vapidClaims(authorization: string, publicKey: string): Record<string, unknown> {
  const [, token = '', key] = /^vapid t=([^,]+), ?k=(.+)$/.exec(authorization) ?? [];
  if (key !== publicKey) throw new Error('Another public key');
  const [header = '', claims = '', signature = ''] = token.split('.');
  const point = Buffer.from(publicKey, 'base64url');
  const verified = verifySignature(
    'sha256',
    Buffer.from(`${header}.${claims}`),
    {
      key: createPublicKey({
        format: 'jwk',
        key: {
          kty: 'EC',
          crv: 'P-256',
          x: point.subarray(1, 33).toString('base64url'),
          y: point.subarray(33).toString('base64url'),
        },
      }),
      dsaEncoding: 'ieee-p1363',
    },
    Buffer.from(signature, 'base64url'),
  );
  if (!verified) throw new Error('The signature is wrong');
  return JSON.parse(Buffer.from(claims, 'base64url').toString()) as Record<string, unknown>;
}
