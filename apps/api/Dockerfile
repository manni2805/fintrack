# FinTrack API: NestJS on Node.js, running as the unprivileged `node` user (ADR 0022).
# Build from the repository root: docker build -f apps/api/Dockerfile .
# The Node.js version matches .nvmrc.

FROM node:26.15.0-alpine3.24@sha256:5ad993aa6dbdfde1ee44f2e9d3cfba127e9985815965d4269b7ade77b54a8392 AS build
WORKDIR /repo
# pnpm in the exact version of packageManager (package.json), installed with npm like in CI.
RUN npm install --global --ignore-scripts pnpm@12.23.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc .nvmrc tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
# Install scripts stay disabled (allowBuilds); the root `prepare` (Git hooks) is not needed here.
RUN pnpm install --frozen-lockfile --ignore-scripts --filter "@fintrack/api..."
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @fintrack/shared run build \
  && pnpm --filter @fintrack/api exec tsc -p tsconfig.build.json \
  && pnpm --filter @fintrack/api deploy --prod --legacy /out
# The PDF export uses Geist from Pane (OFL-1.1, ADR 0016). Pane is a development dependency of the API,
# because as a production dependency it would bring its Angular peers into the image; only the font,
# the package manifest that resolves it and the licence files are copied.
RUN pane=/out/node_modules/@manni2805/pane \
  && mkdir -p "$pane/fonts" \
  && cd apps/api/node_modules/@manni2805/pane \
  && cp package.json LICENSE NOTICE THIRD_PARTY_NOTICES.md "$pane/" \
  && cp -R LICENSES "$pane/" \
  && cp fonts/Geist-Variable.woff2 "$pane/fonts/"
# The licence texts of everything in node_modules in one file (NOTICE). Fails if a package has none.
COPY tools/api-licenses.mjs tools/
RUN node tools/api-licenses.mjs /out /out/3rdpartylicenses.txt

FROM node:26.15.0-alpine3.24@sha256:5ad993aa6dbdfde1ee44f2e9d3cfba127e9985815965d4269b7ade77b54a8392
ENV NODE_ENV=production
# Package managers are not needed at runtime; removing them shrinks the attack surface.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
    /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
# Owned by root and not writable for the `node` user that runs the API.
COPY --from=build /out/package.json ./package.json
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /out/dist ./dist
# The bundled list of common passwords (src/auth/password/common-passwords.ts).
COPY --from=build /out/data ./data
COPY LICENSE NOTICE ./licenses/
COPY --from=build /out/3rdpartylicenses.txt ./licenses/3rdpartylicenses.txt
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# The `migrate` service of compose.yaml runs `node dist/database/migrate.js run` with this image.
CMD ["node", "dist/main.js"]
