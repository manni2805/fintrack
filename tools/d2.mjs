// Provides the pinned D2 binary (tools/d2.lock.json): downloads the release asset for this
// platform into .tools/d2/<version>/, verifies its SHA-256 and extracts it. Cross-platform:
// uses fetch and the `tar` that ships with Windows 10+, Linux and macOS.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The pinned asset (file, checksum, download URL) for a platform and architecture. */
export function assetFor(lock, platform, arch) {
  const key = `${platform}-${arch}`;
  const asset = lock.assets?.[key];
  if (!asset) {
    throw new Error(`D2 ${lock.version} has no pinned asset for ${key} in tools/d2.lock.json`);
  }
  return { file: asset.file, sha256: asset.sha256, url: new URL(asset.file, lock.source).href };
}

/** SHA-256 of a buffer as lower-case hex. */
export function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

/** Where the extracted binary of a version lives. */
export function binaryPath(root, version, platform) {
  const exe = platform === 'win32' ? 'd2.exe' : 'd2';
  return path.join(root, '.tools', 'd2', version, `d2-v${version}`, 'bin', exe);
}

export function readLock(root = ROOT) {
  return JSON.parse(readFileSync(path.join(root, 'tools', 'd2.lock.json'), 'utf8'));
}

/** Returns the path of the pinned D2 binary, downloading and verifying it on first use. */
export async function ensureD2(root = ROOT) {
  const lock = readLock(root);
  const binary = binaryPath(root, lock.version, process.platform);
  if (existsSync(binary)) return binary;

  const asset = assetFor(lock, process.platform, process.arch);
  const dir = path.join(root, '.tools', 'd2', lock.version);
  mkdirSync(dir, { recursive: true });

  console.log(`Downloading D2 ${lock.version} (${asset.file}) …`);
  const response = await fetch(asset.url);
  if (!response.ok) throw new Error(`Download failed: ${response.status} ${asset.url}`);
  const bytes = Buffer.from(await response.arrayBuffer());

  const actual = sha256(bytes);
  if (actual !== asset.sha256) {
    throw new Error(
      `Checksum mismatch for ${asset.file}: expected ${asset.sha256}, got ${actual}. Not extracting.`,
    );
  }

  const archive = path.join(dir, asset.file);
  writeFileSync(archive, bytes);
  const result = spawnSync('tar', ['-xzf', asset.file], { cwd: dir, stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`Extracting ${asset.file} failed`);
  if (!existsSync(binary)) throw new Error(`D2 binary not found after extraction: ${binary}`);
  return binary;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const binary = await ensureD2();
  const args = process.argv.slice(2);
  const result = spawnSync(binary, args.length > 0 ? args : ['--version'], { stdio: 'inherit' });
  process.exit(result.status ?? 1);
}
