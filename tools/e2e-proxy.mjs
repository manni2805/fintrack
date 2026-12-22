// The TLS reverse proxy of the end-to-end tests (tools/e2e.mjs). FinTrack leaves TLS to a proxy of
// the self-hoster; without one the API refuses `APP_URL` and browsers refuse `__Host-` cookies.

import { createHash } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';

/** A file of the web server, uncompressed. */
function read(port, path) {
  return new Promise((resolve, reject) => {
    const request = http.get({ host: '127.0.0.1', port, path }, (answer) => {
      answer.toArray().then((parts) => {
        const headers = { ...answer.headers };
        delete headers['content-length'];
        resolve({ headers, body: Buffer.concat(parts).toString() });
      }, reject);
    });
    request.on('error', reject);
  });
}

/** `index.html` with a mark, or `ngsw.json` with the hash of that one: a version the service worker accepts. */
async function newVersion(port, file) {
  const index = await read(port, '/index.html');
  index.body = index.body.replace('</head>', '<meta name="e2e-version" content="new"></head>');
  if (file === '/index.html') return index;
  const { headers, body } = await read(port, file);
  const manifest = JSON.parse(body);
  manifest.timestamp += 1;
  manifest.hashTable['/index.html'] = createHash('sha1').update(index.body).digest('hex');
  return { headers, body: JSON.stringify(manifest) };
}

/**
 * Starts the proxy on a free port of 127.0.0.1. `target` is the port of the web container; it is
 * known only later, because Docker chooses it, so it is set with `forwardTo()`.
 *
 * `X-Forwarded-For` passes as the test sent it: every browser context of the suite has an address
 * of its own there, like the devices of real users, so that the rate limits per address stay on
 * and tests do not use up each other's attempts. A real proxy must never do that.
 *
 * A browser that sends `X-E2E-Unreachable` finds no API behind the proxy (502), while the other tests go on.
 * One that sends `X-E2E-New-Version` gets a new version of the app: another `index.html`, and an
 * `ngsw.json` that names it.
 */
export async function startProxy({ key, cert }) {
  let target = 0;
  const server = https.createServer({ key, cert }, (request, response) => {
    if (request.headers['x-e2e-unreachable'] && request.url.startsWith('/api/')) {
      response.writeHead(502, { 'content-type': 'text/html' });
      response.end('<html>Bad gateway</html>');
      return;
    }
    const file = request.url.split('?')[0];
    if (request.headers['x-e2e-new-version'] && (file === '/index.html' || file === '/ngsw.json')) {
      newVersion(target, file).then(
        ({ headers, body }) => response.writeHead(200, headers).end(body),
        () => response.writeHead(502).end(),
      );
      return;
    }
    const headers = { 'x-forwarded-for': request.socket.remoteAddress, ...request.headers };
    const forwarded = http.request(
      { host: '127.0.0.1', port: target, method: request.method, path: request.url, headers },
      (answer) => {
        response.writeHead(answer.statusCode, answer.rawHeaders);
        answer.pipe(response);
      },
    );
    forwarded.on('error', () => {
      if (!response.headersSent) response.writeHead(502);
      response.end();
    });
    response.on('close', () => forwarded.destroy());
    request.pipe(forwarded);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    port: server.address().port,
    forwardTo: (port) => {
      target = port;
    },
    close: () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  };
}
