import { getRouteApi, useNavigate, useRouter } from '@tanstack/react-router'
import { lazy, Suspense, useMemo, useState } from 'react'

import { Button, Callout, Input, Spinner } from '@quill/ui'

import {
  useLoadedWorkspace,
  useReference,
  useReferenceArtifact,
  type ReferenceArtifact,
  type ReferenceKind,
  type ReferenceSnapshotDto,
} from '../../lib/api/index.ts'
import { importOnDemand } from '../../lib/on-demand-imports.ts'
import type { ExplorerState } from '@quill/schema-explorer/view-state'

// The explorer is for the schema tab alone, and loads with it.
const SchemaExplorer = lazy(async () => ({
  default: (await importOnDemand(() => import('@quill/schema-explorer'))).SchemaExplorer,
}))

const routeApi = getRouteApi('/_authenticated/w/$workspaceSlug/reference')

/**
 * The workspace's reference index (ADR-065): the last code and schema
 * snapshots an ingestion stored, and a browser over one of them.
 *
 * The page does not fetch the artifact until a reader asks for it. A code
 * index is tens of megabytes, and the snapshot's provenance — when it was
 * captured, from which commit, how many symbols or tables — answers half the
 * question before the bytes arrive.
 *
 * Code results need a query: eighteen thousand symbols are not a list a page
 * should draw, so an empty search says how many there are and asks for a
 * name. A schema is smaller, so it loads with the page into the explorer
 * (`schema/`).
 */
export function ReferencePage() {
  const { workspaceSlug } = routeApi.useParams()
  const search = routeApi.useSearch()
  const navigate = useNavigate()
  const workspace = useLoadedWorkspace(workspaceSlug).data
  const kind: ReferenceKind = search.kind === 'code' ? 'code' : 'schema'
  const query = search.q ?? ''

  const reference = useReference(workspace.id, kind)
  const latest = reference.data?.latest ?? null
  const [loaded, setLoaded] = useState<string | null>(null)
  // The snapshot on display is loaded only when its own id was: a disabled query
  // can still hold another visit's cached bytes, which are not what the reader asked for.
  // A schema is small and every one of its views is a link, so it loads with the page.
  const showing = latest !== null && (kind === 'schema' || loaded === latest.id)
  const artifact = useReferenceArtifact(workspace.id, kind, latest?.id, showing)

  // Each kind has its own params, so switching starts from none.
  const setKind = (next: ReferenceKind): void => {
    void navigate({
      to: '/w/$workspaceSlug/reference',
      params: { workspaceSlug },
      search: next === 'schema' ? {} : { kind: next },
      replace: true,
    })
  }

  const setQuery = (next: string): void => {
    const { q: _previous, ...rest } = search
    void navigate({
      to: '/w/$workspaceSlug/reference',
      params: { workspaceSlug },
      search: next === '' ? rest : { ...rest, q: next },
      replace: true,
      resetScroll: false,
    })
  }

  return (
    <div className="flex flex-col gap-4 px-4 py-6 sm:px-8">
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div>
          <h1 className="text-xl font-semibold text-foreground">Reference</h1>
          <p className="text-sm text-muted max-sm:sr-only">
            Code and database structure, as of the commit shown below.
          </p>
        </div>
        <div
          className="flex w-fit items-center gap-1 rounded-lg border border-border bg-surface p-1"
          role="group"
          aria-label="Reference kind"
        >
          <button
            type="button"
            aria-pressed={kind === 'schema'}
            onClick={() => setKind('schema')}
            className="rounded-md px-3 py-1 text-xs text-muted hover:text-foreground aria-pressed:bg-surface-raised aria-pressed:font-medium aria-pressed:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          >
            Schema
          </button>
          <button
            type="button"
            aria-pressed={kind === 'code'}
            onClick={() => setKind('code')}
            className="rounded-md px-3 py-1 text-xs text-muted hover:text-foreground aria-pressed:bg-surface-raised aria-pressed:font-medium aria-pressed:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          >
            Code
          </button>
        </div>
      </header>

      {reference.isPending ? <Spinner /> : null}
      {reference.isError ? (
        <Callout tone="danger" title="The reference index could not be read">
          Reload the page to try again.
        </Callout>
      ) : null}

      {reference.isSuccess && latest === null ? (
        <Callout tone="info" title="No snapshot yet">
          Nothing has been indexed for this workspace yet. An administrator can add it with{' '}
          <code>reference:ingest</code>.
        </Callout>
      ) : null}

      {latest === null ? null : (
        <Snapshot
          snapshot={latest}
          kind={kind}
          loaded={showing}
          onLoad={() => {
            // Loading again re-reads the bytes; setting the same id would change nothing.
            if (showing) void artifact.refetch()
            else setLoaded(latest.id)
          }}
          loading={artifact.isFetching}
        />
      )}

      {artifact.isError ? (
        <Callout tone="danger" title="That snapshot's artifact could not be read">
          The stored file for this snapshot is missing. Ingest it again.
        </Callout>
      ) : null}

      {showing && artifact.isSuccess ? (
        kind === 'schema' ? (
          <SchemaContents artifact={artifact.data} search={search} query={query} />
        ) : (
          <CodeContents artifact={artifact.data} query={query} onQuery={setQuery} />
        )
      ) : null}
    </div>
  )
}

function Snapshot({
  snapshot,
  kind,
  loaded,
  loading,
  onLoad,
}: {
  readonly snapshot: ReferenceSnapshotDto
  readonly kind: ReferenceKind
  readonly loaded: boolean
  readonly loading: boolean
  readonly onLoad: () => void
}) {
  return (
    <section
      aria-labelledby="reference-snapshot"
      className="flex items-center justify-between gap-3 border-y border-border py-2"
    >
      <div className="min-w-0">
        <h2 id="reference-snapshot" className="sr-only">
          {kind === 'schema' ? 'Schema snapshot' : 'Code snapshot'}
        </h2>
        <p className="text-xs text-muted">
          Captured <time dateTime={snapshot.capturedAt}>{readableDate(snapshot.capturedAt)}</time>{' '}
          from commit <code className="break-all text-foreground">{snapshot.sourceCommit}</code>
          {' · '}
          {kind === 'schema'
            ? `${String(snapshot.tableCount)} tables`
            : `${String(snapshot.symbolCount)} symbols`}
          {' · '}
          {readableBytes(snapshot.artifactSize)}, format version {String(snapshot.artifactVersion)}
        </p>
      </div>
      <Button type="button" variant="secondary" size="sm" onClick={onLoad} disabled={loading}>
        {loaded ? 'Load again' : 'Load snapshot'}
      </Button>
    </section>
  )
}

/** The explorer, told where its views live: the state is this route's search params. */
function SchemaContents({
  artifact,
  search,
  query,
}: {
  readonly artifact: ReferenceArtifact
  readonly search: ExplorerState
  readonly query: string
}) {
  const { workspaceSlug } = routeApi.useParams()
  const navigate = useNavigate()
  const router = useRouter()
  const to = '/w/$workspaceSlug/reference'
  const params = { workspaceSlug }
  return (
    <Suspense fallback={<Spinner />}>
      <SchemaExplorer
        snapshot={artifact}
        state={search}
        initialQuery={query}
        hrefFor={(next) => router.buildLocation({ to, params, search: next }).href}
        onStateChange={(next, { replace = false } = {}) => {
          void navigate({ to, params, search: next, replace, resetScroll: !replace })
        }}
      />
    </Suspense>
  )
}

function FilterForm({
  label,
  query,
  placeholder,
  onQuery,
}: {
  readonly label: string
  readonly query: string
  readonly placeholder: string
  readonly onQuery: (value: string) => void
}) {
  return (
    <form
      className="flex w-full max-w-md items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        const value = new FormData(event.currentTarget).get('q')
        onQuery(typeof value === 'string' ? value : '')
      }}
    >
      <Input label={label} name="q" type="search" defaultValue={query} placeholder={placeholder} />
      <Button type="submit">Filter</Button>
    </form>
  )
}

function CodeContents({
  artifact,
  query,
  onQuery,
}: {
  readonly artifact: ReferenceArtifact
  readonly query: string
  readonly onQuery: (value: string) => void
}) {
  const symbols = useMemo(() => readCode(artifact), [artifact])
  if (symbols === null) {
    return (
      <Callout tone="danger" title="This code artifact cannot be read">
        Its shape is not the one this page knows. Ingest a snapshot from the current toolchain.
      </Callout>
    )
  }
  const needle = query.trim().toLowerCase()
  if (needle.length < 2) {
    return (
      <section aria-labelledby="reference-contents" className="flex flex-col gap-3">
        <h2 id="reference-contents" className="text-sm font-semibold text-foreground">
          {symbols.length.toLocaleString()} symbols
        </h2>
        <FilterForm
          label="Find a symbol"
          query={query}
          placeholder="Two characters or more: name, signature or doc text"
          onQuery={onQuery}
        />
        <p className="text-sm text-muted">
          Type at least two characters to search the artifact. The page reads it from this browser
          only after you load it; nothing is sent anywhere.
        </p>
      </section>
    )
  }

  const matches = symbols.filter((symbol) => matchesSymbol(symbol, needle)).slice(0, 100)
  return (
    <section aria-labelledby="reference-contents" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="reference-contents" className="text-sm font-semibold text-foreground">
          {matches.length} of {symbols.length.toLocaleString()} symbols
        </h2>
        <FilterForm
          label="Find a symbol"
          query={query}
          placeholder="name, signature or doc text"
          onQuery={onQuery}
        />
      </div>
      {matches.length === 0 ? (
        <p className="text-sm text-muted">No symbol matches “{query.trim()}”.</p>
      ) : (
        <ol aria-label="Symbols" className="flex flex-col gap-2">
          {matches.map((symbol) => (
            <li key={symbol.key} className="rounded-lg border border-border bg-surface px-4 py-3">
              <div className="flex flex-wrap items-baseline gap-2">
                <h3 className="text-sm font-semibold text-foreground">
                  {symbol.parent === undefined ? '' : `${symbol.parent.name}.`}
                  {symbol.name}
                </h3>
                <span className="text-xs text-muted">{symbol.kind}</span>
                <span className="text-xs text-muted">
                  {symbol.package}/{symbol.module}
                </span>
              </div>
              <pre className="mt-2 overflow-x-auto text-xs text-foreground">
                <code>{symbol.signature}</code>
              </pre>
              {symbol.description === '' ? null : (
                <p className="mt-2 max-w-3xl text-sm text-muted">{symbol.description}</p>
              )}
              {symbol.seeAlso === undefined ? null : (
                <p className="mt-1 text-xs text-muted">
                  See also: {symbol.seeAlso.map((reference) => reference.name).join(', ')}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Artifact shapes
// ---------------------------------------------------------------------------

interface CodeSymbol {
  /** The moniker where the artifact has one: unique, where a member's name is not. */
  readonly key: string
  readonly name: string
  readonly parent?: { readonly name: string }
  readonly seeAlso?: readonly { readonly name: string }[]
  readonly kind: string
  readonly package: string
  readonly module: string
  readonly signature: string
  readonly description: string
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const stringAt = (value: Record<string, unknown>, key: string): string | undefined =>
  typeof value[key] === 'string' ? value[key] : undefined

function readCode(artifact: ReferenceArtifact): readonly CodeSymbol[] | null {
  if (!isRecord(artifact) || !isRecord(artifact['files'])) return null
  const symbols: CodeSymbol[] = []
  for (const [path, file] of Object.entries(artifact['files'])) {
    if (!isRecord(file) || !Array.isArray(file['symbols'])) continue
    for (const [index, value] of file['symbols'].entries()) {
      if (!isRecord(value)) continue
      const name = stringAt(value, 'name')
      const signature = stringAt(value, 'signature')
      if (name === undefined || signature === undefined) continue
      const parent = isRecord(value['parent']) ? stringAt(value['parent'], 'name') : undefined
      const seeAlso = Array.isArray(value['seeAlso'])
        ? value['seeAlso'].flatMap((reference) => {
            if (!isRecord(reference)) return []
            const referenceName = stringAt(reference, 'name')
            return referenceName === undefined ? [] : [{ name: referenceName }]
          })
        : []
      symbols.push({
        key: stringAt(value, 'moniker') ?? `${path}#${String(index)}`,
        name,
        signature,
        kind: stringAt(value, 'kind') ?? 'symbol',
        package: stringAt(value, 'package') ?? '',
        module: stringAt(value, 'module') ?? '',
        description: stringAt(value, 'description') ?? '',
        ...(parent === undefined ? {} : { parent: { name: parent } }),
        ...(seeAlso.length === 0 ? {} : { seeAlso }),
      })
    }
  }
  return symbols
}

function matchesSymbol(symbol: CodeSymbol, needle: string): boolean {
  return (
    symbol.name.toLowerCase().includes(needle) ||
    symbol.signature.toLowerCase().includes(needle) ||
    symbol.description.toLowerCase().includes(needle) ||
    `${symbol.package}/${symbol.module}`.toLowerCase().includes(needle) ||
    (symbol.parent?.name.toLowerCase().includes(needle) ?? false) ||
    (symbol.seeAlso?.some((reference) => reference.name.toLowerCase().includes(needle)) ?? false)
  )
}

function readableDate(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

function readableBytes(bytes: number): string {
  if (bytes < 1024) return `${String(bytes)} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
