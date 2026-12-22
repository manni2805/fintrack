// Checks the web container (nginx) against a stub API (CI job "Docker build"; needs Docker):
// - client address (ADR 0020): a forged X-Forwarded-For from an untrusted peer does not reach the
//   API; behind a trusted reverse proxy (TRUSTED_PROXIES) the address that proxy appended is used;
// - TRUSTED_PROXIES: too broad or invalid entries stop the container, empty logs a warning;
// - headers (ADR 0013): CSP, HSTS and the other headers on app responses, nginx's own errors and
//   /healthz; nothing added to proxied API responses; nginx's API errors as problem+json;
// - media type and caching of the files that keep their name (manifest, icons, service worker);
// - `api` is resolved at request time: a restarted API is found again.
// Runs everything on a throwaway Docker network and removes it.
// Usage: node tools/check-web-proxy.mjs <web image>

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

/** Values of TRUSTED_PROXIES and whether the container accepts them. */
export const TRUSTED_PROXIES_CASES = [
  { value: '0.0.0.0/0', valid: false },
  { value: '::/0', valid: false },
  { value: '10.0.0.0/7', valid: false },
  { value: 'fd00::/15', valid: false },
  { value: '10.91.80.1/33', valid: false },
  { value: '300.1.1.1', valid: false },
  { value: '10.91.80', valid: false },
  { value: 'evil;x', valid: false },
  { value: '10.91.80.1, *', valid: false },
  { value: '10.91.80.1', valid: true },
  { value: '10.0.0.0/8', valid: true },
  { value: 'fd00::/16', valid: true },
  { value: '10.91.80.1, 192.168.1.10/32', valid: true },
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

/** Headers nginx sets on every app response (security-headers.conf). */
const APP_HEADERS = [
  'content-security-policy',
  'strict-transport-security',
  'x-content-type-options',
  'x-frame-options',
  'referrer-policy',
  'permissions-policy',
  'cross-origin-opener-policy',
  'cross-origin-resource-policy',
];

/** Headers of nginx's own API errors (api-error-headers.conf, the same as the API's). */
const API_ERROR_HEADERS = APP_HEADERS.filter((name) => name !== 'permissions-policy');

/** Files that keep their name in every version: a browser has to ask each time whether they changed. */
const REVALIDATED = { status: 200, kind: 'app', cacheControl: 'no-cache' };

/** Requests of the header check: path or step name → expected status, kind, media type and Cache-Control. */
const HEADER_EXPECTATIONS = {
  '/': { status: 200, kind: 'app', cacheControl: 'no-cache' },
  '/goals/42': { status: 200, kind: 'app', cacheControl: 'no-cache' },
  '/main-ABCDEFGH.js': { status: 404, kind: 'app', cacheControl: 'no-store' },
  '/ngsw.json': { status: 200, kind: 'app', cacheControl: 'no-cache' },
  '/ngsw-worker.js': { ...REVALIDATED, contentType: 'application/javascript' },
  '/index.html': { ...REVALIDATED, contentType: 'text/html' },
  '/manifest.webmanifest': { ...REVALIDATED, contentType: 'application/manifest+json' },
  '/icons/icon-512.png': { ...REVALIDATED, contentType: 'image/png' },
  '/icons/icon.svg': { ...REVALIDATED, contentType: 'image/svg+xml' },
  '/healthz': { status: 200, kind: 'app', cacheControl: 'no-store' },
  '/api': { status: 404, kind: 'api-error', code: 'NOT_FOUND' },
  '/api/echo': { status: 200, kind: 'proxied' },
  'api down': { status: 502, kind: 'api-error', code: 'INTERNAL_ERROR' },
  'api restarted': { status: 200, kind: 'proxied' },
};

/** Problems with the responses of the header check; empty if all is well. */
export function verifyHeaders(responses) {
  const problems = [];
  for (const [name, expected] of Object.entries(HEADER_EXPECTATIONS)) {
    const response = responses[name];
    if (!response) {
      problems.push(`${name}: no response`);
      continue;
    }
    const { status, headers, body } = response;
    if (status !== expected.status) {
      problems.push(`${name}: status ${status}, expected ${expected.status}`);
    }
    if (expected.kind === 'app' || expected.kind === 'api-error') {
      const required = expected.kind === 'app' ? APP_HEADERS : API_ERROR_HEADERS;
      for (const header of required) {
        if (!headers[header]) problems.push(`${name}: ${header} missing`);
      }
      const csp = headers['content-security-policy'] ?? '';
      if (/unsafe-inline|unsafe-eval/.test(csp)) {
        problems.push(`${name}: content-security-policy allows 'unsafe-inline'`);
      }
      if (expected.kind === 'app' && csp && !csp.includes("style-src 'self'")) {
        problems.push(`${name}: content-security-policy without style-src 'self'`);
      }
    }
    if (expected.cacheControl && headers['cache-control'] !== expected.cacheControl) {
      problems.push(
        `${name}: cache-control is '${headers['cache-control']}', expected '${expected.cacheControl}'`,
      );
    }
    const type = (headers['content-type'] ?? '').split(';')[0];
    if (expected.contentType && type !== expected.contentType) {
      problems.push(`${name}: content-type is ${type}, expected ${expected.contentType}`);
    }
    if (expected.kind === 'api-error') {
      if (type !== 'application/problem+json') {
        problems.push(`${name}: content-type is ${type}, expected application/problem+json`);
      } else if (JSON.parse(body).code !== expected.code) {
        problems.push(`${name}: problem code is not ${expected.code}`);
      }
    }
    if (expected.kind === 'proxied') {
      for (const header of APP_HEADERS) {
        if (headers[header]) problems.push(`${name}: nginx added ${header} to an API response`);
      }
    }
  }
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

/** Waits for the web container, then fetches what FETCH_PATHS lists and prints one JSON object. */
const CLIENT = `(async () => {
  const get = async (path) => {
    const res = await fetch('http://web:8080' + path, {
      redirect: 'manual',
      headers: { 'x-forwarded-for': process.env.FORWARDED_FOR ?? '', forwarded: 'for=${FORGED}' },
    });
    return { status: res.status, headers: Object.fromEntries(res.headers), body: await res.text() };
  };
  for (let i = 0; i < 60; i++) {
    try {
      if ((await get('/healthz')).status === 200) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  const result = {};
  for (const path of process.env.FETCH_PATHS.split(' ')) result[path] = await get(path);
  console.log(JSON.stringify(result));
})().catch((error) => {
  console.error(String(error));
  process.exit(1);
});`;

function docker(args, { check = true } = {}) {
  const result = spawnSync('docker', args, { encoding: 'utf8' });
  if (check && result.status !== 0) {
    throw new Error(`docker ${args[0]} failed: ${(result.stderr || result.stdout).trim()}`);
  }
  return result;
}

const HARDENING = ['--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges'];

/** A throwaway network with a stub API and the web container; removed by `close()`. */
function startEnvironment({ webImage, nodeImage, suffix, trustedProxies }) {
  const network = `fintrack-web-check-${suffix}`;
  const api = `${network}-api`;
  const web = `${network}-web`;
  const startApi = () =>
    docker([
      'run',
      '-d',
      '--name',
      api,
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
  docker(['network', 'create', '--subnet', SUBNET, network]);
  try {
    startApi();
    docker([
      'run',
      '-d',
      '--name',
      web,
      '--network',
      network,
      '--network-alias',
      'web',
      ...HARDENING,
      '--tmpfs',
      '/tmp:uid=101,gid=101',
      '-e',
      `TRUSTED_PROXIES=${trustedProxies}`,
      webImage,
    ]);
  } catch (error) {
    docker(['rm', '-f', api, web], { check: false });
    docker(['network', 'rm', network], { check: false });
    throw error;
  }
  return {
    fetch(paths, forwardedFor = '') {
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
        `FORWARDED_FOR=${forwardedFor}`,
        '-e',
        `FETCH_PATHS=${paths.join(' ')}`,
        nodeImage,
        'node',
        '-e',
        CLIENT,
      ]).stdout.trim();
      return JSON.parse(output.split('\n').at(-1));
    },
    stopApi: () => docker(['rm', '-f', api]),
    startApi,
    close() {
      docker(['rm', '-f', api, web], { check: false });
      docker(['network', 'rm', network], { check: false });
    },
  };
}

function checkClientAddress(options) {
  return PROXY_CASES.flatMap((proxyCase, index) => {
    const env = startEnvironment({
      ...options,
      suffix: `${options.suffix}-ip${index}`,
      trustedProxies: proxyCase.trustedProxies,
    });
    try {
      const seen = JSON.parse(env.fetch(['/api/echo'], proxyCase.forwardedFor)['/api/echo'].body);
      return verifyCase(proxyCase, seen);
    } finally {
      env.close();
    }
  });
}

function checkHeaders(options) {
  const env = startEnvironment({
    ...options,
    suffix: `${options.suffix}-headers`,
    trustedProxies: '',
  });
  try {
    const paths = Object.keys(HEADER_EXPECTATIONS).filter((name) => name.startsWith('/'));
    const responses = env.fetch(paths);
    env.stopApi();
    responses['api down'] = env.fetch(['/api/echo'])['/api/echo'];
    env.startApi();
    // nginx re-resolves `api` once the cached answer expires (resolver valid=10s).
    let restarted;
    for (let attempt = 0; attempt < 15; attempt++) {
      restarted = env.fetch(['/api/echo'])['/api/echo'];
      if (restarted.status === 200) break;
      spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, 2000)']);
    }
    responses['api restarted'] = restarted;
    return verifyHeaders(responses);
  } finally {
    env.close();
  }
}

/** Runs only the entrypoint script of the image with each TRUSTED_PROXIES value. */
function checkTrustedProxies({ webImage }) {
  const problems = [];
  for (const { value, valid } of TRUSTED_PROXIES_CASES) {
    const result = docker(
      [
        'run',
        '--rm',
        '--read-only',
        '--tmpfs',
        '/tmp:uid=101,gid=101',
        '-e',
        `TRUSTED_PROXIES=${value}`,
        '--entrypoint',
        '/docker-entrypoint.d/15-trusted-proxies.sh',
        webImage,
      ],
      { check: false },
    );
    if (valid && result.status !== 0) problems.push(`TRUSTED_PROXIES '${value}' was rejected`);
    if (!valid && (result.status === 0 || !result.stderr.includes('TRUSTED_PROXIES'))) {
      problems.push(`TRUSTED_PROXIES '${value}' was not rejected with a message`);
    }
  }
  const empty = docker(
    [
      'run',
      '--rm',
      '--read-only',
      '--tmpfs',
      '/tmp:uid=101,gid=101',
      '--entrypoint',
      '/docker-entrypoint.d/15-trusted-proxies.sh',
      webImage,
    ],
    { check: false },
  );
  if (empty.status !== 0 || !empty.stderr.includes('WARNING: TRUSTED_PROXIES is empty')) {
    problems.push('an empty TRUSTED_PROXIES does not log a warning');
  }
  // The whole container, not only the script: a too broad entry must stop it.
  const stopped = docker(
    [
      'run',
      '--rm',
      '--read-only',
      '--tmpfs',
      '/tmp:uid=101,gid=101',
      '-e',
      'TRUSTED_PROXIES=0.0.0.0/0',
      webImage,
    ],
    { check: false },
  );
  if (stopped.status === 0) problems.push("the container started with TRUSTED_PROXIES '0.0.0.0/0'");
  return problems;
}

function main([webImage]) {
  if (!webImage) {
    console.error('Usage: node tools/check-web-proxy.mjs <web image>');
    return 2;
  }
  const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const nodeImage = nodeImageOf(readFileSync(path.join(root, 'apps/api/Dockerfile'), 'utf8'));
  const options = { webImage, nodeImage, suffix: String(process.pid) };
  const problems = [];
  for (const [name, check] of [
    ['client address', checkClientAddress],
    ['TRUSTED_PROXIES validation', checkTrustedProxies],
    ['security headers and API errors', checkHeaders],
  ]) {
    const found = check(options);
    console.log(`${found.length === 0 ? 'ok  ' : 'FAIL'} ${name}`);
    problems.push(...found);
  }
  for (const problem of problems) console.error(`  - ${problem}`);
  return problems.length === 0 ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
