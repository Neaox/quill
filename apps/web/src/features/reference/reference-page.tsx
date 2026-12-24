import { getRouteApi, useNavigate, useRouter } from '@tanstack/react-router'
import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react'

import {
  absoluteDate,
  Button,
  Callout,
  InfoIcon,
  Input,
  Popover,
  RelativeTime,
  Spinner,
} from '@quill/ui'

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

  const title = (
    <>
      <h1 className="text-base font-semibold text-foreground">Reference</h1>
      <div
        className="flex w-fit items-center gap-0.5 rounded-lg bg-surface p-0.5"
        role="group"
        aria-label="Reference kind"
      >
        {KINDS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={kind === value}
            onClick={() => setKind(value)}
            className="cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium text-foreground-soft hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring aria-pressed:bg-surface-raised aria-pressed:text-foreground aria-pressed:shadow-raised pointer-coarse:py-2"
          >
            {label}
          </button>
        ))}
      </div>
    </>
  )
  const details =
    latest === null ? null : (
      <SnapshotDetails
        snapshot={latest}
        kind={kind}
        loading={artifact.isFetching}
        onReload={showing ? () => void artifact.refetch() : undefined}
      />
    )
  // The explorer has a toolbar of its own, with the page's title and facts in it.
  const explorer = kind === 'schema' && showing && artifact.isSuccess

  const problems = (
    <>
      {reference.isPending || (kind === 'schema' && artifact.isLoading) ? <Spinner /> : null}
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
      {artifact.isError ? (
        <Callout tone="danger" title="That snapshot's artifact could not be read">
          The stored file for this snapshot is missing. Ingest it again.
        </Callout>
      ) : null}
    </>
  )

  if (explorer) {
    return (
      <SchemaContents
        artifact={artifact.data}
        search={search}
        query={query}
        leading={title}
        trailing={details}
      />
    )
  }

  return (
    <div className="flex flex-col">
      <Bar title={title} details={details} />
      <div className="flex flex-col gap-4 px-4 py-6 sm:px-6">
        {problems}
        {latest !== null && kind === 'code' && !showing ? (
          <div className="flex flex-col items-start gap-2">
            <p className="text-sm text-muted">
              {latest.symbolCount.toLocaleString()} symbols. A code index is large, so it is read
              only when you ask for it.
            </p>
            <Button size="sm" onClick={() => setLoaded(latest.id)} disabled={artifact.isFetching}>
              Load snapshot
            </Button>
          </div>
        ) : null}
        {showing && kind === 'code' && artifact.isSuccess ? (
          <CodeContents artifact={artifact.data} query={query} onQuery={setQuery} />
        ) : null}
      </div>
    </div>
  )
}

/** The page's bar where the explorer, which has one of its own, is not on show. */
function Bar({ title, details }: { readonly title: ReactNode; readonly details: ReactNode }) {
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-4 py-2 sm:px-6">
      {title}
      <div className="ms-auto">{details}</div>
    </header>
  )
}

const KINDS: readonly (readonly [ReferenceKind, string])[] = [
  ['schema', 'Schema'],
  ['code', 'Code'],
]

/** Where the snapshot came from: how old it is in sight, the rest a press away. */
function SnapshotDetails({
  snapshot,
  kind,
  loading,
  onReload,
}: {
  readonly snapshot: ReferenceSnapshotDto
  readonly kind: ReferenceKind
  readonly loading: boolean
  /** Reads the artifact again, once it has been read. */
  readonly onReload: (() => void) | undefined
}) {
  const captured = new Date(snapshot.capturedAt)
  const known = !Number.isNaN(captured.getTime())
  return (
    <section
      aria-label={kind === 'schema' ? 'Schema snapshot' : 'Code snapshot'}
      className="flex items-center gap-1 text-2xs whitespace-nowrap text-muted"
    >
      <span className="@max-6xl:sr-only">
        Captured {known ? <RelativeTime value={captured} /> : snapshot.capturedAt}
      </span>
      <Popover label="About this snapshot" title="About this snapshot" trigger={<InfoIcon />}>
        <div className="flex flex-col gap-3 p-4 text-xs whitespace-normal">
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5">
            <dt className="text-muted">Captured</dt>
            <dd>
              <time dateTime={snapshot.capturedAt}>
                {known ? absoluteDate(captured) : snapshot.capturedAt}
              </time>
            </dd>
            <dt className="text-muted">Commit</dt>
            <dd>
              <code className="break-all">{snapshot.sourceCommit}</code>
            </dd>
            <dt className="text-muted">{kind === 'schema' ? 'Tables' : 'Symbols'}</dt>
            <dd>{kind === 'schema' ? snapshot.tableCount : snapshot.symbolCount}</dd>
            <dt className="text-muted">Size</dt>
            <dd>{readableBytes(snapshot.artifactSize)}</dd>
            <dt className="text-muted">Format</dt>
            <dd>Version {snapshot.artifactVersion}</dd>
          </dl>
          {onReload === undefined ? null : (
            <Button
              variant="secondary"
              size="sm"
              onClick={onReload}
              disabled={loading}
              className="self-start"
            >
              Load again
            </Button>
          )}
        </div>
      </Popover>
    </section>
  )
}

/** The explorer, told where its views live: the state is this route's search params. */
function SchemaContents({
  artifact,
  search,
  query,
  leading,
  trailing,
}: {
  readonly artifact: ReferenceArtifact
  readonly search: ExplorerState
  readonly query: string
  readonly leading: ReactNode
  readonly trailing: ReactNode
}) {
  const { workspaceSlug } = routeApi.useParams()
  const navigate = useNavigate()
  const router = useRouter()
  const to = '/w/$workspaceSlug/reference'
  const params = { workspaceSlug }
  return (
    <Suspense
      // The same bar while the explorer's code arrives, so the title does not jump.
      fallback={
        <>
          <Bar title={leading} details={trailing} />
          <div className="p-6">
            <Spinner />
          </div>
        </>
      }
    >
      <SchemaExplorer
        snapshot={artifact}
        state={search}
        initialQuery={query}
        leading={leading}
        trailing={trailing}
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

function readableBytes(bytes: number): string {
  if (bytes < 1024) return `${String(bytes)} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
