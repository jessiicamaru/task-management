# syntax=docker/dockerfile:1.7
#
# The web client. Production is a Render Static Site (#66) built from source, so there is no
# runtime image: `dev` serves Vite for the compose stack, `build` produces dist/ for CI artefacts
# or for anyone serving the bundle themselves.
#
#   docker build --target build --build-arg VITE_API_URL=https://api.example.com -t tm-web-build web

ARG NODE_IMAGE=node:22.23.4-alpine@sha256:0e1754758c2df4cfa3e68d59e2e1b7374bb7fd9ea6328eaaacf15cc934af8202

FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci && npm cache clean --force

# ---- dev: Vite dev server; compose bind-mounts the sources over /app --------------------------
FROM deps AS dev
COPY . .
EXPOSE 5173
# --host 0.0.0.0: Vite binds to localhost by default, which is unreachable from outside the
# container — the port is published and nothing answers, with no error anywhere.
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]

# ---- build: type-check and bundle ---------------------------------------------------------------
FROM deps AS build
COPY . .
# Inlined into the bundle at build time and public (see .env.example).
ARG VITE_API_URL
ENV VITE_API_URL=${VITE_API_URL}
# The app only: the tests import ../server/openapi.json, which is outside this build context.
RUN npx tsc -p tsconfig.app.json && npx vite build
