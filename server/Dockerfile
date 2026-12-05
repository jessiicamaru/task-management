# syntax=docker/dockerfile:1.7
#
# The API image. Build from the repository root — the entrypoint (#40) lives in docker/:
#
#   docker build -f server/Dockerfile -t task-management --build-arg GIT_SHA=$(git rev-parse --short HEAD) .
#
# The build context is filtered by server/Dockerfile.dockerignore (an allowlist), not the root
# .dockerignore.

# Pinned to a patch version and digest so a build is reproducible; Dependabot (#44) bumps it.
ARG NODE_IMAGE=node:22.23.4-alpine@sha256:0e1754758c2df4cfa3e68d59e2e1b7374bb7fd9ea6328eaaacf15cc934af8202
# The runtime stage starts from plain Alpine — the release NODE_IMAGE is built on — and takes only
# the node binary: npm, corepack and yarn (~25 MB) are never used at runtime, and deleting them in a
# later layer would not shrink the image. Bump both together.
ARG ALPINE_IMAGE=alpine:3.24.4@sha256:f59abe656b692d901e184be3445e084786602108599d2a51d229c0f5a48c71bf

# ---- deps: production dependencies only ---------------------------------------------------------
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
# --ignore-scripts: `prepare` installs git hooks (husky is a devDependency and there is no .git
# here). Native modules come as prebuilt per-platform packages (@node-rs/argon2-linux-x64-musl),
# so no install script is needed for them either.
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

# ---- build: compile TypeScript -------------------------------------------------------------------
# Lint and tests are not run here: CI (#41) runs them on every pull request, and running them in
# every image build would only slow it down. This stage only produces dist/.
FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY server/package.json server/package-lock.json ./
RUN npm ci --ignore-scripts
COPY server/tsconfig.json server/tsconfig.build.json ./
COPY server/src ./src
RUN npm run build

# ---- dev: the compose stack's API (#39) — sources bind-mounted, tsx watch -------------------------
FROM ${NODE_IMAGE} AS dev
WORKDIR /app
COPY server/package.json server/package-lock.json ./
RUN npm ci --ignore-scripts
EXPOSE 3000
CMD ["npm", "run", "dev"]

# ---- node: the binary the runtime copies ----------------------------------------------------------
FROM ${NODE_IMAGE} AS node

# ---- runtime ------------------------------------------------------------------------------------
FROM ${ALPINE_IMAGE} AS runtime
ENV NODE_ENV=production
# The node binary links libstdc++ and libgcc. tini as PID 1: forwards SIGTERM to Node and reaps
# zombies (Node as PID 1 does neither by default). The node user matches the official image's
# (uid/gid 1000), so file ownership is what it was.
# `apk upgrade` first: the pinned base digest only moves when Dependabot bumps it, and Alpine ships
# security fixes (busybox, openssl) as package updates in between. Without it a fix that already
# exists fails the Trivy gate until the next base image release.
RUN apk upgrade --no-cache   && apk add --no-cache libstdc++ libgcc tini   && addgroup -g 1000 node   && adduser -u 1000 -G node -s /bin/sh -D node
COPY --from=node /usr/local/bin/node /usr/local/bin/node
WORKDIR /app
# Dependencies before code: a source-only change reuses this layer instead of reinstalling.
COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node server/package.json ./
COPY --chown=node:node server/migrations ./migrations
COPY --chown=node:node --chmod=755 docker/entrypoint.sh ./docker/entrypoint.sh
COPY --from=build --chown=node:node /app/dist ./dist

# Reported by /healthz as version+sha (#8), so the running build is identifiable from outside.
ARG GIT_SHA=""
ENV GIT_SHA=${GIT_SHA}

# Never root: a container escape would start as root.
USER node
EXPOSE 3000

# Used by docker run and compose; Render has its own health check (/healthz, #46).
HEALTHCHECK --interval=30s --timeout=3s --start-period=30s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT:-3000}/healthz" > /dev/null || exit 1

# tini → entrypoint (wait for the database, migrate) → exec node. RUN_MIGRATIONS=false skips the
# middle step for a container pointed at a database someone else migrates.
ENTRYPOINT ["/sbin/tini", "--", "/app/docker/entrypoint.sh"]
CMD ["node", "dist/server.js"]
