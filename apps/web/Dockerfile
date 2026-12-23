# FinTrack web: the Angular build served by unprivileged nginx, which sets the CSP and the security
# headers and proxies /api to the `api` service (ADRs 0013, 0020, 0021, 0022).
# Build from the repository root: docker build -f apps/web/Dockerfile .

FROM node:26.15.0-alpine3.24@sha256:5ad993aa6dbdfde1ee44f2e9d3cfba127e9985815965d4269b7ade77b54a8392 AS build
WORKDIR /repo
RUN npm install --global --ignore-scripts pnpm@12.23.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc .nvmrc tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --ignore-scripts --filter "@fintrack/web..."
COPY packages/shared packages/shared
COPY apps/web apps/web
COPY tools/web-csp.mjs tools/web-licenses.mjs tools/
RUN pnpm --filter @fintrack/shared run build \
  && pnpm --filter @fintrack/web run build \
  && node tools/web-csp.mjs apps/web/dist/web/browser /out/csp.conf \
  && node tools/web-licenses.mjs apps/web/dist/web/3rdpartylicenses.txt /out/3rdpartylicenses.txt \
  && cp apps/web/node_modules/@manni2805/pane/LICENSES/OFL-1.1.txt /out/geist.txt

FROM nginxinc/nginx-unprivileged:1.31.7-alpine3.24@sha256:b5047b9b76845eac124358373c6852377c52e4b05834a47647e955dd91cb8f1e
# The image's defaults are replaced: its access log would record client addresses, and its
# default site would answer instead of FinTrack.
COPY apps/web/nginx/nginx.conf /etc/nginx/nginx.conf
COPY apps/web/nginx/fintrack.conf /etc/nginx/conf.d/default.conf
COPY apps/web/nginx/security-headers.conf apps/web/nginx/api-error-headers.conf /etc/nginx/fintrack/
COPY --from=build /out/csp.conf /etc/nginx/fintrack/csp.conf
COPY --chmod=0755 apps/web/nginx/15-trusted-proxies.sh /docker-entrypoint.d/15-trusted-proxies.sh
COPY --from=build /repo/apps/web/dist/web/browser /usr/share/nginx/html
# Licences of the bundled npm packages, served next to licenses/lucide.txt (NOTICE).
COPY --from=build /out/3rdpartylicenses.txt /usr/share/nginx/html/licenses/3rdpartylicenses.txt
# Angular collects only the LICENSE file of a package, so the one of the Geist fonts in Pane is missing.
COPY --from=build /out/geist.txt /usr/share/nginx/html/licenses/geist.txt
COPY LICENSE /usr/share/nginx/html/licenses/fintrack.txt
USER 101
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/healthz"]
