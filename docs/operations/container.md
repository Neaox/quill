# Running Quill from the container image

One image holds the server and the built web app (`quill-plan.md` §25). It needs PostgreSQL and an SMTP relay; S3-compatible storage is optional. Backup and restore are in [backup.md](backup.md); the Helm chart and the upgrade guide are still M4 work.

## Build

```sh
docker build -t quill .
```

The server runs its TypeScript sources directly, as it does in development, so there is no server bundle. The build installs the whole workspace once, to build the web app and the document worker, and then the runtime is assembled from what runs and nothing else:

- the server and the workspace packages it imports, as pnpm resolves them (`--filter "@quill/server..."`), without tests or benchmarks;
- their production dependencies, installed fresh rather than pruned, so no build tool, test runner or type checker is left behind, with type declarations, source maps and Markdown removed;
- the web app's built files only: React, the editor and the diagram libraries are in its bundle and are never installed;
- the migrations and their journal, without drizzle-kit's schema snapshots;
- Alpine with Node's binary copied in, plus git (2.49 or later, which the build checks) for repository sources and backups, `pg_dump` and `pg_restore` for backups, and no npm, yarn or corepack.

The image is about 390 MB: Node is over a third of it, the application about a third, git and its libraries most of the rest. Node's binary is linked against the Alpine it was built on, so the Dockerfile names both images from one `ALPINE_VERSION`: the build stages use the Node image's `alpine<release>` tag and the runtime uses `alpine:<release>`. To move to a new Node or Alpine release, change `NODE_VERSION` or `ALPINE_VERSION`; a Node image not yet published for that Alpine fails the build rather than mismatching.

## Run

```sh
docker run -p 3000:3000 --env-file quill.env -v quill-data:/data quill
```

The image sets these, and a deployment rarely changes them:

| Variable | In the image | What it is |
| --- | --- | --- |
| `NODE_ENV` | `production` | Turns off the API explorer and refuses a missing `DATABASE_URL` |
| `PORT`, `HOST` | `3000`, `0.0.0.0` | Where the server listens |
| `WEB_ROOT` | `/app/apps/web/dist` | The built web app, which the server serves itself (`plugins/web-app.ts`) |
| `CONTENT_STORE_PATH` | `/data/content` | Published documents and their history |
| `BLOB_STORE_PATH` | `/data/blobs` | Attachments, when `BLOB_STORE=filesystem` |
| `SOURCE_CACHE_PATH` | `/data/sources` | Disposable clones of repositories that workspaces read (ADR-061) |

A deployment must set at least these; under `NODE_ENV=production` the server refuses to start without the first five:

| Variable | Why |
| --- | --- |
| `DATABASE_URL` | The server migrates it on start, under an advisory lock |
| `APP_URL` | The public `https://` origin readers use; cookies, CSRF and links depend on it |
| `QUILL_MASTER_KEY` | Base64, 32 bytes (`openssl rand -base64 32`). Wraps the secrets entered in the product (ADR-034); it is the one thing a restore cannot rebuild, so keep it with the backups, apart from them |
| `MAIL_DRIVER` | `smtp`: the development driver only logs mail, and is refused in production |
| `SMTP_HOST`, `SMTP_FROM` | The relay and the sender address; `SMTP_PORT` and `SMTP_USER` as the relay needs. The password goes into the secrets store as `smtp/password`, like the OIDC client secret below |
| `TRUST_PROXY` | The number of proxies in front, so rate limits key on the reader's address |

Everything else is in `.env.example` and `apps/server/README.md`.

`/healthz` answers while the process runs; `/readyz` once it can serve. The image's health check reads `/readyz`.

## Compose

`compose.prod.yaml` is a reference deployment of Quill and PostgreSQL 17 on one host. It has no credentials of its own:

```sh
cp quill.env.example quill.env    # edit it: APP_URL, QUILL_MASTER_KEY, the SMTP relay
export POSTGRES_PASSWORD=$(openssl rand -hex 24)
export COMPOSE_FILE=compose.prod.yaml    # or pass -f to every command; the default file is the development stack
docker compose up -d
```

`POSTGRES_PASSWORD` must be set on every `docker compose` command that touches the stack, so keep it in the environment of whoever runs them. The data lives in the `postgres-data` and `quill-data` volumes. Put a reverse proxy in front for TLS; set `APP_URL` to its address and `TRUST_PROXY` to the number of proxies. `tools` is a profile that runs one command with the server's configuration: backups and the secrets command below.

## A workforce instance behind single sign-on

An internal documentation instance, read by staff only, usually signs everyone in through the company's identity provider and lets membership there decide who reads what:

```sh
OIDC_PROVIDERS=workforce
OIDC_WORKFORCE_PRESET=entra            # or generic, google-workspace, cognito, auth0
OIDC_WORKFORCE_TENANT_ID=…
OIDC_WORKFORCE_CLIENT_ID=…
OIDC_WORKFORCE_ALLOW_LINKING=false
# Only people in one of these provider groups may sign in at all; a leaver
# is refused at their next sign-in and loses every session.
OIDC_WORKFORCE_REQUIRED_GROUPS=staff
# Provider group = Quill group. Grant collections to the Quill groups.
OIDC_WORKFORCE_GROUP_MAP="engineering=Engineering; support=Support; founders=Founders; staff=Staff"
# Quill group = role over the whole instance, ensured at each boot.
OIDC_WORKFORCE_GROUP_GRANTS="Staff=viewer"
```

The client secret goes into the secrets store, never the environment:

```sh
docker exec -it <container> node apps/server/src/scripts/secrets-set-cli.ts oidc/workforce/client-secret
```

Create the Quill groups the map and the grants name before the server starts and anyone signs in: a name that matches no group, or two, grants nothing, and the sign-in's audit row lists it as `unmappedGroups`.

## Upgrading

Pull the new image and start it: the server runs its migrations under an advisory lock before it serves, and a minor or patch release needs nothing else. From the first beta, only a major release may need a manual step, and such a release names the step when it starts (ADR-024).

PostgreSQL is upgraded separately, on your schedule: Quill supports a range of majors (17 today), so a database upgrade and a Quill upgrade never have to happen together. A managed database is upgraded by its provider. The automatic upgrade of a Quill-run database, with a dump taken first and the old cluster kept, arrives with the reference Compose file and the Helm chart (M4).
