// The TLS reverse proxy of the end-to-end tests (tools/e2e.mjs). FinTrack leaves TLS to a proxy of
// the self-hoster; without one the API refuses `APP_URL` and browsers refuse `__Host-` cookies.

import http from 'node:http';
import https from 'node:https';

/**
 * Starts the proxy on a free port of 127.0.0.1. `target` is the port of the web container; it is
 * known only later, because Docker chooses it, so it is set with `forwardTo()`.
 *
 * `X-Forwarded-For` passes as the test sent it: every browser context of the suite has an address
 * of its own there, like the devices of real users, so that the rate limits per address stay on
 * and tests do not use up each other's attempts. A real proxy must never do that.
 */
export async function startProxy({ key, cert }) {
  let target = 0;
  const server = https.createServer({ key, cert }, (request, response) => {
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
