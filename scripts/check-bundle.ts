/**
 * Bundle-budget gate (AGENTS.md rule 13; quill-plan.md section 31): reads
 * `apps/web/dist/.vite/manifest.json` and, for each route in `ROUTES`,
 * resolves the transitive set of JS and CSS files loaded on first render —
 * the entry (or dynamic-import chunk) plus everything it reaches through
 * *static* `imports`, never through `dynamicImports` — because a
 * dynamically imported route (the editor, the design showcase, the revision
 * diff view) is exactly the code a reader who never opens it should not pay
 * for (ADR-030). Each file is measured raw and gzipped at level 9, the level
 * the plan's budget is stated in; brotli is reported alongside for
 * information, not gated, since the plan does not set a brotli figure.
 *
 * "KB" throughout means 1024 bytes, matching the budget-tooling convention
 * (webpack's `performance.maxAssetSize`, `size-limit`, Chrome DevTools),
 * not the SI decimal kilobyte.
 *
 * A route is more than one entry now: `@tanstack/router-plugin`'s
 * `autoCodeSplitting` gives every route component its own chunk, so opening a
 * document costs the application entry, the workspace shell's component, and
 * the document page's component, and each row below measures that whole set
 * with shared files counted once.
 *
 * Only the reading route (`/w/:workspaceSlug/d/:documentId`) has a budget
 * today: quill-plan.md section 31 states one bundle figure, 250 KB gzipped
 * for "the reading route", and reserves the rest of its table for latency
 * and throughput targets (document open time, editor keystroke latency,
 * search query time, ...) that are not bundle sizes and have no place in a
 * bundle-size gate. The workspace home, the editor, presentation mode and the
 * organisation editor are listed as informational rows so a regression there
 * is still visible, but none has a stated byte budget, so none can fail the
 * gate.
 *
 * Wired into `pnpm check` as its last step, after `pnpm build`, so the gate
 * measures the `dist` that build just produced; it blocks in CI like every
 * other step (`docs/operations/bundle-budget.md`).
 *
 * Usage:
 *   node scripts/check-bundle.ts             # requires apps/web/dist already built
 *   node scripts/check-bundle.ts --build      # builds first if dist is missing
 */
import { execSync } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'
import { brotliCompressSync, constants as zlibConstants, gzipSync } from 'node:zlib'

const KB = 1024

interface RouteConfig {
  /** Short name printed in the table; also what a reader would call the route. */
  readonly name: string
  /**
   * The manifest keys to start the graph walk from, measured as one set with
   * shared files counted once. A route is more than one entry now that the
   * router plugin's `autoCodeSplitting` gives every route component its own
   * chunk: opening a document loads the application entry, the workspace
   * shell's component, and the document page's component, and what a reader
   * pays for is all three.
   *
   * A key is either an HTML entry ("index.html") or a route file with the
   * plugin's own split suffix — `<route file>?tsr-split=component` — which is
   * the key the manifest records for a split route component.
   */
  readonly entries: readonly string[]
  /** Gzip byte budget, or `undefined` for an informational row that never fails the gate. */
  readonly budgetBytes: number | undefined
  /**
   * Manifest keys of modules this route fetches on demand, and must keep on
   * demand: each has to be a chunk of its own (a dynamic entry, so the manifest
   * names it) that the route's static graph never reaches. The budget alone
   * would let one of them slide back into the first-render graph unnoticed
   * until the total crossed the line; this fails the gate the day it happens.
   */
  readonly onDemand?: readonly string[]
}

/** The manifest key the router plugin gives a route file's split component. */
function routeComponent(routeFile: string): string {
  return `src/routes/${routeFile}?tsr-split=component`
}

/**
 * The one place budgets live (rule 13). Add a row here, not a number
 * scattered through the script, when the plan gains a new bundle figure.
 */
const ROUTES: readonly RouteConfig[] = [
  {
    name: 'reading',
    entries: [
      'index.html',
      // The authentication gate is a layout route with a component of its own
      // (it hosts the search palette), so opening a document loads its chunk
      // too, and a budget that left it out would under-report what a reader
      // actually pays for.
      routeComponent('_authenticated/route.tsx'),
      routeComponent('_authenticated/w/$workspaceSlug/route.tsx'),
      routeComponent('_authenticated/w/$workspaceSlug/d/$documentId/index.tsx'),
    ],
    budgetBytes: 250 * KB,
    onDemand: [
      // The editor (quill-plan.md section 31: "editor loaded on demand").
      routeComponent('_authenticated/w/$workspaceSlug/d/$documentId/edit.tsx'),
      // The overlays' machinery: drawn closed without it, fetched in idle time
      // (`packages/ui/src/lib/on-demand.ts`).
      '../../packages/ui/src/components/menu-panels.tsx',
      '../../packages/ui/src/components/dialog-panels.tsx',
      '../../packages/ui/src/components/tooltip-panels.tsx',
      '../../packages/ui/src/components/popover-panels.tsx',
      '../../packages/ui/src/components/sonner-toaster.tsx',
      // What a body can take a moment after it is drawn: code colours,
      // diagrams, animated emoji.
      'src/features/documents/deferred-enhancements.ts',
      // Dialogs a reader opens rarely, if ever.
      'src/features/search/search-dialog.tsx',
      'src/features/share/share-dialog.tsx',
      'src/features/workspaces/move-document-dialog.tsx',
      'src/features/workspaces/delete-document-dialog.tsx',
      'src/features/documents/attachments-dialog.tsx',
      // Renaming from a phone, where the header has no room for the inline field.
      'src/features/workspaces/rename-document-dialog.tsx',
    ],
  },
  {
    name: 'workspace home',
    entries: [
      'index.html',
      routeComponent('_authenticated/route.tsx'),
      routeComponent('_authenticated/w/$workspaceSlug/route.tsx'),
      routeComponent('_authenticated/w/$workspaceSlug/index.tsx'),
    ],
    budgetBytes: undefined,
  },
  {
    name: 'search results',
    entries: [
      'index.html',
      routeComponent('_authenticated/route.tsx'),
      routeComponent('_authenticated/w/$workspaceSlug/route.tsx'),
      routeComponent('_authenticated/w/$workspaceSlug/search.tsx'),
    ],
    budgetBytes: undefined,
  },
  {
    name: 'reference',
    entries: [
      'index.html',
      routeComponent('_authenticated/route.tsx'),
      routeComponent('_authenticated/w/$workspaceSlug/route.tsx'),
      routeComponent('_authenticated/w/$workspaceSlug/reference.tsx'),
    ],
    budgetBytes: undefined,
    // The graph libraries, loaded only when a graph is opened.
    onDemand: [
      '../../packages/schema-explorer/src/index.ts',
      '../../packages/schema-explorer/src/graph/graph-view.tsx',
    ],
  },
  {
    name: 'editor',
    entries: [routeComponent('_authenticated/w/$workspaceSlug/d/$documentId/edit.tsx')],
    budgetBytes: undefined,
  },
  {
    // The external reader's page. Informational like the rows around it —
    // quill-plan.md section 31 states one bundle figure and it is the reading
    // route's — but worth measuring, because this is the surface a stranger
    // with no cache and no account meets first.
    name: 'share link',
    entries: [
      'index.html',
      routeComponent('share/$token/route.tsx'),
      routeComponent('share/$token/index.tsx'),
      // A subtree link's reader loads this one too, and it is the same set of
      // files either way, so the row measures the whole surface.
      routeComponent('share/$token/d/$documentRef/index.tsx'),
    ],
    budgetBytes: undefined,
  },
  {
    name: 'presentation',
    entries: [routeComponent('_authenticated/w/$workspaceSlug_/d/$documentId/present.tsx')],
    budgetBytes: undefined,
  },
  {
    name: 'organisation',
    entries: [routeComponent('_authenticated/admin/organisation.tsx')],
    budgetBytes: undefined,
  },
  {
    // The one route that pulls `@quill/theme`'s palette generator, colour
    // rules and doctor. It is listed so a regression there is visible, and it
    // is listed *separately* so the reading route's budget above stays the
    // proof that none of it reaches a reader (review 2026-09-13, H1).
    name: 'settings theme',
    entries: [
      routeComponent('_authenticated/admin/settings/route.tsx'),
      routeComponent('_authenticated/admin/settings/theme.tsx'),
    ],
    budgetBytes: undefined,
  },
]

const DEFAULT_DIST_DIR = 'apps/web/dist'
const TOP_FILES_COUNT = 5

interface ManifestChunk {
  readonly file: string
  readonly css?: readonly string[]
  readonly imports?: readonly string[]
  readonly dynamicImports?: readonly string[]
  readonly isDynamicEntry?: boolean
}

type Manifest = Readonly<Record<string, ManifestChunk>>

/** The transitive static (entry + `imports`, never `dynamicImports`) file set reachable from `entryKey`. */
function resolveRouteFiles(
  manifest: Manifest,
  entryKeys: readonly string[],
): {
  readonly js: readonly string[]
  readonly css: readonly string[]
  /** Every manifest key the walk visited. */
  readonly keys: ReadonlySet<string>
} {
  const js = new Set<string>()
  const css = new Set<string>()
  const seen = new Set<string>()
  const queue = [...entryKeys]

  while (queue.length > 0) {
    const key = queue.shift()
    if (key === undefined || seen.has(key)) continue
    seen.add(key)

    const chunk = manifest[key]
    if (!chunk) throw new Error(`manifest has no entry for "${key}"`)

    js.add(chunk.file)
    for (const file of chunk.css ?? []) css.add(file)
    for (const imported of chunk.imports ?? []) queue.push(imported)
    // dynamicImports deliberately not queued: those are separate on-demand chunks.
  }

  return { js: [...js], css: [...css], keys: seen }
}

interface FileMeasurement {
  readonly path: string
  readonly rawBytes: number
  readonly gzipBytes: number
  readonly brotliBytes: number
}

function measureFile(distDir: string, relPath: string): FileMeasurement {
  const bytes = readFileSync(join(distDir, relPath))
  const gzip = gzipSync(bytes, { level: 9 })
  const brotli = brotliCompressSync(bytes, {
    params: { [zlibConstants.BROTLI_PARAM_QUALITY]: zlibConstants.BROTLI_MAX_QUALITY },
  })
  return {
    path: relPath,
    rawBytes: bytes.length,
    gzipBytes: gzip.length,
    brotliBytes: brotli.length,
  }
}

interface RouteReport {
  readonly name: string
  readonly files: readonly FileMeasurement[]
  readonly rawBytes: number
  readonly gzipBytes: number
  readonly brotliBytes: number
  readonly budgetBytes: number | undefined
  /** Why an on-demand module is not, one sentence each; empty when all are. */
  readonly onDemandViolations: readonly string[]
  readonly status: 'PASS' | 'FAIL' | 'INFO'
}

function sum(measurements: readonly FileMeasurement[], key: keyof FileMeasurement): number {
  return measurements.reduce((total, measurement) => total + (measurement[key] as number), 0)
}

function statusFor(
  gzipBytes: number,
  budgetBytes: number | undefined,
  violations: readonly string[],
): RouteReport['status'] {
  if (violations.length > 0) return 'FAIL'
  if (budgetBytes === undefined) return 'INFO'
  return gzipBytes <= budgetBytes ? 'PASS' : 'FAIL'
}

/** What is wrong with each of the route's on-demand modules, if anything. */
function onDemandViolations(
  manifest: Manifest,
  reached: ReadonlySet<string>,
  onDemand: readonly string[],
): readonly string[] {
  return onDemand.flatMap((key) => {
    if (manifest[key]?.isDynamicEntry !== true) {
      return [`${key} is not a chunk of its own; something imports it statically`]
    }
    return reached.has(key) ? [`${key} is loaded with the route, not on demand`] : []
  })
}

function measureRoute(distDir: string, manifest: Manifest, route: RouteConfig): RouteReport {
  const { js, css, keys } = resolveRouteFiles(manifest, route.entries)
  const files = [...js, ...css].map((relPath) => measureFile(distDir, relPath))
  const gzipBytes = sum(files, 'gzipBytes')
  const violations = onDemandViolations(manifest, keys, route.onDemand ?? [])
  return {
    name: route.name,
    files,
    rawBytes: sum(files, 'rawBytes'),
    gzipBytes,
    brotliBytes: sum(files, 'brotliBytes'),
    budgetBytes: route.budgetBytes,
    onDemandViolations: violations,
    status: statusFor(gzipBytes, route.budgetBytes, violations),
  }
}

function checkRoutes(
  distDir: string,
  manifest: Manifest,
  routes: readonly RouteConfig[],
): readonly RouteReport[] {
  return routes.map((route) => measureRoute(distDir, manifest, route))
}

function exitCodeFor(reports: readonly RouteReport[]): number {
  return reports.some((report) => report.status === 'FAIL') ? 1 : 0
}

function formatKb(bytes: number): string {
  return `${(bytes / KB).toFixed(1)} KB`
}

function formatBudget(budgetBytes: number | undefined): string {
  return budgetBytes === undefined ? '—' : formatKb(budgetBytes)
}

function padEnd(value: string, width: number): string {
  return value.length >= width ? value : value + ' '.repeat(width - value.length)
}

function padStart(value: string, width: number): string {
  return value.length >= width ? value : ' '.repeat(width - value.length) + value
}

/** Renders the route table as fixed-width columns; no table library pulled in for seven rows. */
function renderTable(reports: readonly RouteReport[]): string {
  const headers = ['Route', 'Files', 'Raw', 'Gzip', 'Brotli', 'Budget', 'Status']
  const rows = reports.map((report) => [
    report.name,
    String(report.files.length),
    formatKb(report.rawBytes),
    formatKb(report.gzipBytes),
    formatKb(report.brotliBytes),
    formatBudget(report.budgetBytes),
    report.status,
  ])
  const widths = headers.map((header, index) =>
    Math.max(header.length, ...rows.map((row) => row[index]?.length ?? 0)),
  )
  const renderRow = (cells: readonly string[]): string =>
    cells.map((cell, index) => padEnd(cell, widths[index] ?? 0)).join('  ')
  const separator = widths.map((width) => '-'.repeat(width)).join('  ')
  return [renderRow(headers), separator, ...rows.map((row) => renderRow(row))].join('\n')
}

/** The largest files in a route's graph, gzip-largest first, so a regression is diagnosable at a glance. */
function topLargestFiles(
  files: readonly FileMeasurement[],
  count = TOP_FILES_COUNT,
): readonly FileMeasurement[] {
  return files.toSorted((a, b) => b.gzipBytes - a.gzipBytes).slice(0, count)
}

function renderTopFiles(files: readonly FileMeasurement[]): string {
  const widest = Math.max(...files.map((file) => file.path.length))
  return files
    .map(
      (file) =>
        `  ${padEnd(file.path, widest)}  raw ${padStart(formatKb(file.rawBytes), 9)}  gzip ${padStart(formatKb(file.gzipBytes), 9)}`,
    )
    .join('\n')
}

function readManifest(manifestPath: string): Manifest {
  return JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest
}

interface RunResult {
  readonly reports: readonly RouteReport[]
  readonly exitCode: number
}

/** Pure entry point tests drive directly against a temp `distDir`/`manifestPath`, with no build and no CLI. */
function runCheck(
  distDir: string,
  manifestPath: string,
  routes: readonly RouteConfig[] = ROUTES,
): RunResult {
  const manifest = readManifest(manifestPath)
  const reports = checkRoutes(distDir, manifest, routes)
  return { reports, exitCode: exitCodeFor(reports) }
}

function manifestPathFor(distDir: string): string {
  return join(distDir, '.vite', 'manifest.json')
}

function buildWebApp(): void {
  console.log('apps/web/dist is missing a manifest; building @quill/web...')
  execSync('pnpm --filter @quill/web build', { stdio: 'inherit' })
}

function main(): void {
  const args = process.argv.slice(2)
  const shouldBuild = args.includes('--build')
  const distDir = DEFAULT_DIST_DIR
  const manifestPath = manifestPathFor(distDir)

  if (!existsSync(manifestPath)) {
    if (!shouldBuild) {
      console.error(
        `${manifestPath} not found. Run "pnpm --filter @quill/web build" first, or pass --build.`,
      )
      process.exitCode = 1
      return
    }
    buildWebApp()
    if (!existsSync(manifestPath)) {
      console.error(`${manifestPath} still missing after building; is build.manifest enabled?`)
      process.exitCode = 1
      return
    }
  }

  if (!statSync(distDir).isDirectory()) {
    console.error(`${distDir} is not a directory.`)
    process.exitCode = 1
    return
  }

  const { reports, exitCode } = runCheck(distDir, manifestPath)

  console.log(renderTable(reports))

  const reading = reports.find((report) => report.name === 'reading')
  if (reading) {
    console.log(`\nLargest files in the reading route (${relative(process.cwd(), distDir)}):`)
    console.log(renderTopFiles(topLargestFiles(reading.files)))
  }

  for (const report of reports) {
    for (const violation of report.onDemandViolations) {
      console.error(`\n${report.name}: ${violation}.`)
    }
  }

  if (exitCode !== 0) {
    console.error(
      '\ncheck:bundle: at least one route exceeds its gzip budget or loads an on-demand module up front.',
    )
  } else {
    console.log('\ncheck:bundle: all budgeted routes are within budget.')
  }

  process.exitCode = exitCode
}

const isMain =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href
if (isMain) main()

export {
  ROUTES,
  checkRoutes,
  exitCodeFor,
  formatKb,
  measureFile,
  renderTable,
  renderTopFiles,
  resolveRouteFiles,
  runCheck,
  topLargestFiles,
}
export type { FileMeasurement, Manifest, ManifestChunk, RouteConfig, RouteReport }
