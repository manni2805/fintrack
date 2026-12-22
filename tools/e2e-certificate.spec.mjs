import { X509Certificate } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createCertificate } from './e2e-certificate.mjs';

describe('createCertificate', () => {
  it('is self-signed, for the host only and valid for a short time', () => {
    const now = new Date('2026-12-22T10:00:00Z');
    const certificate = new X509Certificate(createCertificate('localhost', now).cert);
    expect(certificate.verify(certificate.publicKey)).toBe(true);
    expect(certificate.checkHost('localhost')).toBe('localhost');
    expect(certificate.checkHost('example.org')).toBeUndefined();
    expect(new Date(certificate.validFrom)).toEqual(new Date('2026-12-21T10:00:00Z'));
    expect(new Date(certificate.validTo)).toEqual(new Date('2026-12-23T10:00:00Z'));
  });
});
