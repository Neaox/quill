# @quill/code-index

The portable half of the code and schema reference index (ADR-065): the
versioned artifact, the cache, the Git file set, and the first extractor.

It is deliberately a **spike**, not a finished feature. It answers the first
question of M6a: can Quill build a deterministic, versioned index of its own
TypeScript with the compiler it already runs, without a second compiler or a
new dependency?

## What it owns

- **`artifact.ts`** — `CodeIndexArtifactV1`, a deterministic JSON document of
  packages, files, symbols, usages and doc comments. The format carries a
  version; a reader refuses one it has not shipped. Encoding sorts files,
  symbols and usages so two runs over the same corpus are byte-identical.
- **`cache.ts`** — the cache key (tool, compiler, tsconfig, scope, format),
  the per-file blob plan, and effective signatures through re-exports. A file
  is extracted again when its blob changes; its importers follow when a
  signature moves.
- **`git.ts`** — the worktree file set, blob SHAs from the index and from disk,
  HEAD, commits behind, and the GitHub slug. Arguments are arrays, never a
  shell.
- **`typescript/`** — the compiler-API extractor: top-level functions, consts,
  classes, types and interfaces; resolved signatures and parameters; JSDoc
  tags and descriptions; visibility; line ranges; cyclomatic complexity; and
  the identifier scan that finds usages without a second pass over the
  repository.
- **`typescript/build.ts`** — the first build function. The caller chooses the
  corpus, so a test can index one module and the CLI can index the repository.
- **`typescript/schema-display.ts`** — the first schema-builder display
  transform (Zod): it reads `z.object({...})` into a readable data shape and
  links a named `z.output<typeof X>` alias back to its schema constant.
- **`schema/`** — `parseSqlSchema`, a metadata-only reader for the shapes a
  migration folder uses: schemas, tables, views, columns, types, nullability,
  defaults, primary and unique keys, foreign keys, `COMMENT ON` annotations,
  functions and source lines. `readPostgresSchema` reads the same shapes from
  a live catalog, with indexes, check and exclusion constraints, row-level
  security and its policies, triggers, partition keys and foreign key delete
  actions. It takes a query client as a port, so this package depends on no
  database driver.

## Writing a schema artifact

```sh
pnpm --filter @quill/server reference:schema -- \
  --out schema.json billing=env:BILLING_URL desk=env:DESK_URL
pnpm --filter @quill/server reference:ingest -- \
  --workspace <id> --kind schema --commit <sha> --file schema.json
```

Each argument is `name=env:VARIABLE`: the URL is read from that variable, in the
environment or `.env`, so no password is on the command line. Both commands run in `apps/server`, so a
relative path is read from there. Every database is read in one read-only
transaction, and no connection string is written to the artifact or the output.
With several databases, each table says which one it is in; schemas and
functions that share a name are listed once.

## What it deliberately does not own

- The database connection. The server's `reference:schema` command opens it
  and passes it to the reader.
- The server, the pages, search, permissions and references. They belong to
  the application and web layers.
- A watch mode, a hosted index or a language other than TypeScript.
- Member-level symbols: a class is one symbol today, as in the local spike it
  came from; methods and properties are the next extraction slice.

## Why this shape

The first prototype's local index proved the compiler API, the blob cache and
the identifier scan: 9,103 symbols over the whole non-UI repository in 17
seconds cold and 1.2 seconds warm, with 99.97% agreement against the
compiler's own find-references. This package is that work lifted behind an
artifact contract, not a second parser. The compiler is the one `pnpm
typecheck` already runs, and the artifact is what a CI job can upload and a
server can ingest without a language toolchain.
