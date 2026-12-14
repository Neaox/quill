# ADR-024: Backup, restore, and upgrade policy

**Status:** Accepted
**Date:** 2026-12-14
**Related:** quill-plan.md §25 (operations) and R12; ADR-025 (backend runtime), ADR-033 (compatibility and regression policy), ADR-034 (configuration and data classification), ADR-061 (read-only external Git sources); `docs/operations/container.md`, `renovate.json`, `scripts/check-node-version.ts`

## Context

The owner's direction: upgrades follow semantic versioning, a breaking change after alpha is a major release, and for the most part an operator should not have to do anything to upgrade, the database included. Upgrading should be seamless: a new version is pulled and started, and whatever has to happen to the data happens on its own, behind a backup.

Three things change underneath a running Quill, on three different clocks:

- **Quill itself**, whose releases carry schema migrations. These already run on start under an advisory lock (§25).
- **The platform inside the image**: Node and Alpine. The image carries both, so they are Quill's choice, not the operator's.
- **PostgreSQL**, which is outside the image. Some installations run it from Quill's reference Compose file or Helm chart; most production ones use a managed service or a database team's server.

A new PostgreSQL minor release is a restart. A new major cannot open the previous major's data directory: the cluster has to be converted with `pg_upgrade` or dumped and restored. How other self-hosted products handle that was surveyed before this decision:

- **GitLab** (Omnibus, bundled Postgres) upgrades on package upgrade unless opted out, with `pg_upgrade`. It keeps the old data directory as `data.<old version>` until an administrator removes it. It reverts to the old version if anything fails, and refuses to start the upgrade without room for two copies. An external database is upgraded by its owner.
- **Discourse** (Docker launcher, bundled Postgres) upgrades on rebuild, with `pg_upgrade`. It keeps the old cluster at `postgres_data_old` until `./launcher cleanup`, and on failure the old version can be started again. Its forum records the failures that happen in practice: locale mismatches, extensions missing from one side, disk space.
- **pgautoupgrade** (a drop-in Postgres image) upgrades in place on start, with `pg_upgrade --link`. It deletes the old cluster once the new one is up, and asks the operator to take a backup first.
- **PostgreSQL's own guidance**: copy mode leaves the old cluster startable. Link mode is fast and needs little space, but the old cluster cannot be used once the new one has started. Clone mode is as fast as link and leaves the old cluster intact, but only on file systems with reflinks (Btrfs, XFS, APFS). Both versions' binaries are needed, and the new cluster has no planner statistics until it is analysed.

## Decision

### Versions

- **Semantic versioning, for the product and the API** (ADR-033). Alpha releases are `0.y.z`: a minor release may break, with the migration ADR-033 requires. **From the first beta, `1.0.0-beta.1`, a breaking change is a major release**, with automated migrations for every persisted format. This moves the start of ADR-033's second phase from version 1 to the first beta (amendment recorded there).
- **"Breaking" for operators** includes the platform contract below. Raising the minimum PostgreSQL, narrowing the Node range a source install needs, renaming configuration without the old name still working (ADR-033), or anything that makes an upgrade need a manual step is breaking, and waits for a major.

### An upgrade is: pull, start

- **Minor and patch releases need nothing from the operator.** The new image starts, Quill's migrations run under the advisory lock, and the instance is up. This is already how Quill starts; it becomes a promise.
- **Before it migrates, Quill takes a backup.** When a release has migrations to apply, and the instance has a backup destination (`quill backup`, §25), the server writes a backup before the first migration and records it, so a failed or regretted upgrade has a known point to return to. Expand and contract (ADR-033) means the previous release still runs against the expanded schema, so going back one version needs only the old image until a contract step has run.
- **A major release may need a manual step only when no tool can do it**, and then the upgrade guide (`docs/operations/upgrading.md`, written with M4) carries the step, and the release refuses to start, with that step in its message, until it is done.

### Platforms inside the image

- **Node is an LTS line, and development, CI and the image run the same one.** `.node-version` names the major that version managers and CI use. The Dockerfile's `NODE_VERSION` names the one the image is built on. `pnpm check` fails when they differ, or when the major is odd-numbered, since those never become LTS (`scripts/check-node-version.ts`, ADR-025).
- **The runtime Alpine is the one Node's image is built on**, named once (`ALPINE_VERSION`) for both. A library a new Node links against is caught by the build, which runs `node --version` in the runtime stage.
- **Moving the image to a newer LTS or Alpine is not breaking** for image users and ships in any release. For source installs, `engines` in `package.json` is the contract: widening it is free, narrowing it is breaking.
- **Renovate proposes these updates** (`renovate.json`). Node's major, `.node-version` and Alpine move together in one pull request. A new Node major is proposed only once it is LTS. An Alpine release is proposed only once Node publishes an image for it.

### PostgreSQL

- **Quill supports a range of PostgreSQL majors, not one.** The range today is 17. A newer major joins the range once CI runs the suite against it, and that is a minor release. CI runs against the oldest and the newest supported major. Raising the minimum is breaking: it is announced a minor release ahead, as ADR-033's deprecations are, and ships in a major.
- **The server checks on start.** Below the minimum it refuses to start, naming the minimum and the upgrade guide. Above the newest tested it starts and warns once.
- **A managed or external database is upgraded by its owner**, on their schedule: RDS, Cloud SQL, Azure, or a database team. Because Quill supports a range, a database upgrade and a Quill upgrade never have to happen together.
- **A Postgres that Quill's reference Compose file or Helm chart runs is upgraded automatically, the way GitLab and Discourse do it.** On start, before PostgreSQL itself, an upgrade step compares the data directory's major with the server's. When they differ, it:
  1. checks for room for a second copy, and refuses with a message naming the space needed and the manual path if there is not;
  2. takes a `pg_dumpall` of the old cluster beside the data, so a restore is possible on any version;
  3. runs `pg_upgrade --check`, then `pg_upgrade` in clone mode where the file system supports it, and copy mode otherwise. Never link mode: the old cluster stays startable throughout. The new cluster is initialised with the old one's locale and encoding;
  4. on any failure, leaves the old cluster where it was and starts the old version, logs why, and the Quill instance keeps running;
  5. on success, starts the new version, analyses it (`vacuumdb --analyze-in-stages`), and keeps the old directory and the dump until an administrator removes them with one documented command. Nothing is deleted automatically.

  The step's image carries both the old and the new binaries for each major it can upgrade from, which is what `pg_upgrade` needs. It is built and tested with the reference Compose file and the Helm chart, from the Postgres images Renovate keeps current.
- **The development Compose file follows the same path** once the upgrade step exists. Until then, a Postgres major in `docker-compose.yml` waits for approval on Renovate's dashboard, labelled `breaking`, because it would leave every developer's volume unreadable.

### Backup and restore

`quill backup` and `quill restore`, the recovery point and recovery time, and the restore drill are as §25 states: a Postgres dump, a content-store bundle and a blob manifest. This ADR adds only the two places an upgrade calls them: before Quill's own migrations, and the cluster dump before a Postgres major.

## What enforces it

| Rule | Check | State |
|---|---|---|
| Development, CI and the image run one LTS Node | `pnpm check:node-version` | Built |
| Node, Alpine and `.node-version` move together, LTS only | `renovate.json`, verified with a dry run | Built |
| Image libraries match the Node it copies | `RUN node --version` in the runtime stage | Built |
| A Postgres major in development waits for approval | `renovate.json`, `dependencyDashboardApproval` | Built |
| Supported PostgreSQL range tested at both ends | CI matrix on the oldest and newest major | To build: CI runs 17 only today, which is the whole range |
| Below-minimum PostgreSQL refused on start | a check in the server's start-up, beside the migrator | To build |
| `backup` and `restore` commands | `apps/server/src/scripts/backup/`, and the restore drill in CI (`container`) | Built; the commands are `backup-cli.ts` and `restore-cli.ts`, not `quill backup` |
| Backup before migrating | the migrator calls the backup when a destination is configured | To build |
| Automatic Postgres major upgrade for bundled databases | the upgrade step in the reference Compose file and Helm chart, with an upgrade test from each supported major | To build, with the Compose file and chart (M4) |
| Breaking changes only in majors from the first beta | ADR-033's OpenAPI diff, migration lint and format corpus | As ADR-033 |

## Alternatives considered

- **pgautoupgrade as the bundled database image.** Rejected: link mode, and the old cluster is deleted once the new one starts, so a bad upgrade has no way back except a backup someone else had to remember.
- **Dump and restore for every major.** Simpler and works across architectures, but it takes far longer on a large database and needs the same space. Kept as the fallback the upgrade guide documents, and as the dump taken before every upgrade.
- **PostgreSQL inside Quill's image.** Rejected: most production installations use a managed database, and one process per container is what every container platform expects. The reference Compose file and chart add Postgres beside Quill instead.
- **Pinning one PostgreSQL major.** Rejected: it couples Quill upgrades to database upgrades, which is exactly what makes upgrades manual.
- **Keeping "breaking only in majors" until version 1** (ADR-033 as written). Superseded by the owner's direction: beta users are real users.

## Consequences

- An operator's upgrade is the image tag, for every release short of a major that says otherwise in its own start-up message.
- M4 grows by two pieces, the bundled database's upgrade step and the backup the migrator takes, and the Release 1 journeys gain an upgrade from the previous release's schema and from the previous PostgreSQL major.
- CI gains a second PostgreSQL the day a second major is supported.
- A source install's Node follows `.node-version`, so contributors move LTS line when the image does.
