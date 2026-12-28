# Base image pinned by digest (the multi-platform index), so its contents cannot change under the
# same name; Dependabot proposes the next digest.
# One image for amd64 and arm64: the first two stages run on the build machine's own platform
# (their output is plain JavaScript), and the last one runs no command, so nothing is emulated.
# Build stage: compile the single-page app.
FROM --platform=$BUILDPLATFORM node:26-alpine@sha256:6bd9ab43c0ec0190ca7b2d193906cb8b7edf6e7f4afa43ddeccd6452710bffb5 AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci
COPY . .
# Container builds have no .git: the deployment passes the commit so the version shows it.
ARG PROPARIO_COMMIT=""
RUN PROPARIO_COMMIT=$PROPARIO_COMMIT npm run build && mkdir /app/data

# Production dependencies only, all plain JavaScript, no install scripts.
FROM --platform=$BUILDPLATFORM node:26-alpine@sha256:6bd9ab43c0ec0190ca7b2d193906cb8b7edf6e7f4afa43ddeccd6452710bffb5 AS deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev

# Runtime: Node runs the server's TypeScript directly; non-root, data in /data.
FROM node:26-alpine@sha256:6bd9ab43c0ec0190ca7b2d193906cb8b7edf6e7f4afa43ddeccd6452710bffb5
ENV NODE_ENV=production PORT=8080 DATA_DIR=/data
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY server ./server
COPY src/shared ./src/shared
COPY src/db/factories.ts src/db/types.ts ./src/db/
COPY src/domain/duel.ts src/domain/verdict.ts ./src/domain/
COPY --from=build --chown=node:node /app/data /data
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
CMD ["node", "--disable-warning=ExperimentalWarning", "server/main.ts"]
