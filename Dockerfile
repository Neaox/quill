# syntax=docker/dockerfile:1
#
# One image holding the server and the built web app (quill-plan.md §25). It
# needs Postgres and an SMTP relay; object storage is optional. The runbook is
# docs/operations/container.md.
#
#   docker build -t quill .
#   docker run -p 3000:3000 --env-file quill.env -v quill-data:/data quill
#
# The server runs its TypeScript source directly (Node 24 strips types), so
# the image holds sources rather than a server bundle. What it holds is only
# what runs: the server and the workspace packages it imports, their
# production dependencies (installed fresh, so no build tool is left behind),
# the web app's built files and the document worker's built module. The web
# app's own dependencies — React, the editor, diagrams — are in its bundle and
# are not installed at all.

# The runtime is plain Alpine with Node's binary copied in, so it carries no
# npm or yarn, which nothing runs and a scanner would still report.
# The binary is linked against its own Alpine's libraries, so both images are
# named from one release: the Node image's `alpine<release>` tag.
ARG NODE_VERSION=26
ARG ALPINE_VERSION=3.25

FROM node:${NODE_VERSION}-alpine${ALPINE_VERSION} AS base
ENV PNPM_HOME=/pnpm CI=true
WORKDIR /app
# The pnpm that package.json's `packageManager` names. Node no longer ships
# corepack (from Node 25), so it is installed with the npm the image has.
COPY package.json ./
RUN npm install --global --no-fund --no-audit \
      "$(node -p "require('./package.json').packageManager")"

# Everything, to build the web app and the document worker.
FROM base AS build
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile
RUN pnpm --filter @quill/web build \
 && pnpm --filter @quill/server exec node src/scripts/build-document-worker-cli.ts

# The server and the workspace packages it depends on, as pnpm resolves them,
# without tests, benchmarks or anything installed; plus the built web app.
# Drizzle's schema snapshots are for drizzle-kit generating the next
# migration; the migrator reads only the journal and the SQL.
FROM build AS sources
RUN pnpm --silent --filter "@quill/server..." exec pwd | sed 's|^/app/||' > /tmp/projects \
 && mkdir /out \
 && tar -C /app -cf - \
      --exclude=node_modules --exclude='*.test.ts' --exclude='*.test.tsx' --exclude='*.bench.ts' \
      package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc patches apps/web/dist \
      $(cat /tmp/projects) \
    | tar -C /out -xf - \
 && rm /out/apps/server/drizzle/meta/*_snapshot.json

# Their production dependencies, without what only an editor or a reader of
# the package reads: type declarations, source maps and Markdown.
FROM base AS runtime-tree
COPY --from=sources /out /app
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod --filter "@quill/server..." \
 && rm pnpm-lock.yaml pnpm-workspace.yaml .npmrc \
 && rm -rf patches \
 && find node_modules/.pnpm -type f \
      \( -name '*.d.ts' -o -name '*.d.mts' -o -name '*.d.cts' -o -name '*.map' -o -name '*.md' \) \
      -delete

FROM alpine:${ALPINE_VERSION} AS runtime
# Node links against libstdc++, libgcc and libatomic. git: a workspace that
# reads a repository fetches it with the git CLI, over HTTPS only (ADR-061),
# and a backup bundles each workspace with it. postgresql-client: `pg_dump`
# and `pg_restore` for backup and restore; they must be at least as new as the
# database, and Alpine's default is its newest major, which reads older ones.
# The server handles SIGTERM itself, so it runs as PID 1 without an init.
RUN apk add --no-cache libstdc++ libgcc libatomic git postgresql-client ca-certificates \
 && addgroup -g 1000 node \
 && adduser -u 1000 -G node -s /bin/sh -D node \
 && mkdir -p /data && chown node:node /data
COPY --from=base /usr/local/bin/node /usr/local/bin/node
# A library a new Node release links against and this list lacks fails the
# build here, not the container at start.
RUN node --version
# `git backfill` needs git 2.49 (ADR-061, MINIMUM_GIT_VERSION). An Alpine
# release that ships an older git fails the build here, not a sync at runtime.
RUN git --version \
 && [ "$(git --version | sed -n 's/^git version \([0-9]*\.[0-9]*\).*/\1/p' | { cat; echo 2.49; } | sort -V | head -n 1)" = "2.49" ] \
 && pg_dump --version
WORKDIR /app
COPY --from=runtime-tree --chown=node:node /app /app
USER node
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    WEB_ROOT=/app/apps/web/dist \
    CONTENT_STORE_PATH=/data/content \
    BLOB_STORE_PATH=/data/blobs \
    SOURCE_CACHE_PATH=/data/sources
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/readyz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "apps/server/src/main.ts"]
