// Checks the client address the web container (nginx) forwards to the API (ADR 0020): a forged
// X-Forwarded-For from an untrusted peer must not reach the API, and behind a trusted reverse proxy
// (TRUSTED_PROXIES) the address that proxy appended is used – never the leftmost, client-supplied one.
// Starts a stub API (echoes the forwarding headers) and the given web image on a throwaway Docker
// network, sends requests from a client container with a fixed address, and removes everything.
// Usage: node tools/check-web-proxy.mjs <web image>   (CI job "Docker build"; needs Docker)

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SUBNET = '10.231.77.0/24';
export const CLIENT_IP = '10.231.77.10';
const FORGED = '198.51.100.66';
const REAL_CLIENT = '203.0.113.7';

/** Each case: the TRUSTED_PROXIES of the web container, the header the client sends, the result. */
export const PROXY_CASES = [
  {
    name: 'untrusted peer with a forged X-Forwarded-For',
    trustedProxies: '',
    forwardedFor: FORGED,
    expected: CLIENT_IP,
  },
  {
    name: 'trusted reverse proxy appending the real client',
    trustedProxies: `${CLIENT_IP}/32`,
    forwardedFor: `${FORGED}, ${REAL_CLIENT}`,
    expected: REAL_CLIENT,
  },
];

/** The pinned node image of a Dockerfile (the stub API and the client run on it). */
export function nodeImageOf(dockerfile) {
  const match = /^FROM\s+(node:\S+)/m.exec(dockerfile);
  if (!match) throw new Error('no node image in the Dockerfile');
  return match[1];
}

/** Problems with the headers the stub API saw for a case; empty if all is well. */
export function verifyCase(proxyCase, seen) {
  const problems = [];
  for (const [header, value] of [
    ['X-Forwarded-For', seen.xForwardedFor],
    ['X-Real-IP', seen.xRealIp],
  ]) {
    if (value !== proxyCase.expected) {
      problems.push(`${proxyCase.name}: ${header} is '${value}', expected '${proxyCase.expected}'`);
    }
  }
  if (seen.forwarded !== null) problems.push(`${proxyCase.name}: Forwarded must not reach the API`);
  return problems;
}

const STUB_API = `require('node:http').createServer((req, res) => {
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({
    xForwardedFor: req.headers['x-forwarded-for'] ?? null,
    xRealIp: req.headers['x-real-ip'] ?? null,
    forwarded: req.headers['forwarded'] ?? null,
  }));
}).listen(3000);`;

const CLIENT = `(async () => {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch('http://web:8080/api/echo', {
        headers: { 'x-forwarded-for': process.env.FORWARDED_FOR, forwarded: 'for=${FORGED}' },
      });
      if (res.ok) return console.log(await res.text());
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  console.error('the web container did not answer');
  process.exit(1);
})();`;

function docker(args, { check = true } = {}) {
  const result = spawnSync('docker', args, { encoding: 'utf8' });
  if (check && result.status !== 0) {
    throw new Error(`docker ${args[0]} failed: ${(result.stderr || result.stdout).trim()}`);
  }
  return result.stdout.trim();
}

const HARDENING = ['--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges'];

function runCase(proxyCase, { webImage, nodeImage, suffix }) {
  const network = `fintrack-proxy-check-${suffix}`;
  const containers = [`${network}-api`, `${network}-web`];
  docker(['network', 'create', '--subnet', SUBNET, network]);
  try {
    docker([
      'run',
      '-d',
      '--name',
      containers[0],
      '--network',
      network,
      '--network-alias',
      'api',
      ...HARDENING,
      '--user',
      'node',
      nodeImage,
      'node',
      '-e',
      STUB_API,
    ]);
    docker([
      'run',
      '-d',
      '--name',
      containers[1],
      '--network',
      network,
      '--network-alias',
      'web',
      ...HARDENING,
      '--tmpfs',
      '/tmp:uid=101,gid=101',
      '-e',
      `TRUSTED_PROXIES=${proxyCase.trustedProxies}`,
      webImage,
    ]);
    const output = docker([
      'run',
      '--rm',
      '--network',
      network,
      '--ip',
      CLIENT_IP,
      ...HARDENING,
      '--user',
      'node',
      '-e',
      `FORWARDED_FOR=${proxyCase.forwardedFor}`,
      nodeImage,
      'node',
      '-e',
      CLIENT,
    ]);
    return verifyCase(proxyCase, JSON.parse(output.split('\n').at(-1)));
  } finally {
    docker(['rm', '-f', ...containers], { check: false });
    docker(['network', 'rm', network], { check: false });
  }
}

function main([webImage]) {
  if (!webImage) {
    console.error('Usage: node tools/check-web-proxy.mjs <web image>');
    return 2;
  }
  const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const nodeImage = nodeImageOf(readFileSync(path.join(root, 'apps/api/Dockerfile'), 'utf8'));
  const problems = [];
  PROXY_CASES.forEach((proxyCase, index) => {
    const found = runCase(proxyCase, { webImage, nodeImage, suffix: `${process.pid}-${index}` });
    console.log(`${found.length === 0 ? 'ok  ' : 'FAIL'} ${proxyCase.name}`);
    problems.push(...found);
  });
  for (const problem of problems) console.error(`  - ${problem}`);
  return problems.length === 0 ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
