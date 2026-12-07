import { describe, expect, it } from 'vitest';
import { assetFor, binaryPath, sha256 } from './d2.mjs';

const lock = {
  name: 'd2',
  version: '0.10.1',
  source: 'https://example.test/v0.10.1/',
  assets: {
    'linux-x64': { file: 'd2-v0.10.1-linux-amd64.tar.gz', sha256: 'a'.repeat(64) },
    'win32-x64': { file: 'd2-v0.10.1-windows-amd64.tar.gz', sha256: 'b'.repeat(64) },
  },
};

describe('assetFor', () => {
  it('picks the asset for platform and architecture', () => {
    expect(assetFor(lock, 'linux', 'x64')).toEqual({
      file: 'd2-v0.10.1-linux-amd64.tar.gz',
      sha256: 'a'.repeat(64),
      url: 'https://example.test/v0.10.1/d2-v0.10.1-linux-amd64.tar.gz',
    });
  });

  it('fails with a clear message for an unsupported platform', () => {
    expect(() => assetFor(lock, 'freebsd', 'x64')).toThrow(
      'D2 0.10.1 has no pinned asset for freebsd-x64 in tools/d2.lock.json',
    );
  });
});

describe('sha256', () => {
  it('hashes bytes as lower-case hex', () => {
    expect(sha256(Buffer.from('abc'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(sha256(Buffer.from(''))).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
  });
});

describe('binaryPath', () => {
  it('places the binary in a versioned folder under .tools', () => {
    expect(binaryPath('/repo', '0.10.1', 'linux').split('\\').join('/')).toBe(
      '/repo/.tools/d2/0.10.1/d2-v0.10.1/bin/d2',
    );
    expect(binaryPath('/repo', '0.10.1', 'win32').split('\\').join('/')).toMatch(
      /\.tools\/d2\/0\.10\.1\/d2-v0\.10\.1\/bin\/d2\.exe$/,
    );
  });
});
