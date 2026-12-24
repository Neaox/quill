/**
 * The canvas and everything done on it. The arrangement lives in the view
 * state, so a canvas is a link; what is selected or open is this view's own.
 */
import type { ReactFlowInstance } from '@xyflow/react'
import { useMemo, useRef, useState, type KeyboardEvent } from 'react'

import {
  Button,
  Callout,
  ContextMenu,
  Dialog,
  useNarrowScreen,
  type ContextMenuAnchor,
  type ContextMenuSection,
  type MenuSection,
} from '@quill/ui'

import { domainOfTables, type Domain } from '../grouping.ts'
import type { Database } from '../model.ts'
import { useGoToView, useNavigation, ViewLink } from '../navigation.tsx'
import { joinTree } from '../path.ts'
import { plural } from '../plural.ts'
import { columnList, quoteTable, selectSql } from '../sql.ts'
import { chipStyle } from '../styles.ts'
import { changed, type ExplorerState } from '../view-state.ts'
import {
  addTables,
  canvasOf,
  collapse,
  collapsible,
  encodeCanvas,
  expand,
  expandable,
  hide,
  isolate,
  linesBetween,
  MAX_CANVAS,
  move,
  pin,
  relayout,
  settingsOf,
  shapes,
  type Canvas,
} from './canvas.ts'
import { download, toMermaid, toPng, toSvg, type PictureTable } from './export.ts'
import { fitDuration, GraphCanvas, type FitRequest, type TableDetails } from './graph-canvas.tsx'
import type { Edge } from './graph.ts'
import { Legend, Shortcuts } from './help.tsx'
import { PeekPanel } from './peek-panel.tsx'
import type { RelationLine } from './relation-edge.tsx'
import { SelectionBar } from './selection-bar.tsx'
import { NodeActionsContext, type NodeActions, type TableNode } from './table-node.tsx'
import { Toolbar } from './toolbar.tsx'
import { useHistory } from './use-history.ts'

const HUES = 8
const STEP = 10
const BIG_STEP = 50

interface MenuState {
  /** The table it was opened on, or none for the canvas itself. */
  readonly table: string | undefined
  readonly anchor: ContextMenuAnchor
  readonly returnTo: Element | null
}

export function GraphView({
  database,
  domains,
  search,
}: {
  readonly database: Database
  readonly domains: readonly Domain[]
  readonly search: ExplorerState
}) {
  const go = useGoToView()
  const { hrefFor } = useNavigation()
  const narrow = useNarrowScreen()
  const history = useHistory(search)

  const { table: centreTable, hubs, dir, cols, canvas: arranged, domain: domainId, depth } = search
  const settings = useMemo(
    () => settingsOf(database, { hubs, dir, cols, table: centreTable }),
    [database, hubs, dir, cols, centreTable],
  )
  const { canvas, omitted } = useMemo(
    () => canvasOf(settings, { canvas: arranged, domain: domainId, depth }, domains),
    [settings, arranged, domainId, depth, domains],
  )
  const centre = settings.centre
  const domain = centre === undefined ? domains.find((item) => item.id === domainId) : undefined
  const present = useMemo(() => new Set(canvas.tables.map((table) => table.id)), [canvas])

  const [picked, setPicked] = useState<readonly string[]>([])
  const [peek, setPeek] = useState(false)
  const [multiple, setMultiple] = useState(false)
  const [status, setStatus] = useState('')
  const [fit, setFit] = useState<FitRequest>({ turn: 0, ids: [] })
  const [menu, setMenu] = useState<MenuState | undefined>()
  const [legend, setLegend] = useState(false)
  const [coloured, setColoured] = useState(true)
  const [help, setHelp] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const flow = useRef<ReactFlowInstance<TableNode, RelationLine> | undefined>(undefined)
  const frame = useRef<HTMLDivElement>(null)
  const finder = useRef<HTMLInputElement>(null)

  // A table undone or hidden away is no longer selected.
  const selected = picked.filter((id) => present.has(id))
  const selectedSet = new Set(selected)
  const single = selected.length === 1 ? database.byId.get(selected[0] ?? '') : undefined

  const join = selected.length > 1 ? joinTree(database, selected) : { steps: [], unreached: [] }
  const pathTables = new Set(
    join.steps.length === 0 ? [] : [...selected, ...join.steps.map((step) => step.to)],
  )
  const path = { edges: new Set(join.steps.map((step) => step.edge.id)), tables: pathTables }
  const missing = [...pathTables].filter((id) => !present.has(id))

  const { edges, hiddenHubEdges } = linesBetween(
    settings,
    present,
    new Set([...selected, ...join.steps.map((step) => step.edge.to)]),
  )

  const domainOf = useMemo(() => domainOfTables(domains), [domains])
  const details = useMemo(() => {
    const sizes = shapes(
      settings,
      canvas.tables.map((table) => table.id),
    )
    return new Map(
      canvas.tables.flatMap(({ id, pinned }): [string, TableDetails][] => {
        const table = database.byId.get(id)
        const shape = sizes.get(id)
        if (table === undefined || shape === undefined) return []
        const own = domainOf.get(id)
        return [
          [
            id,
            {
              table,
              shape,
              title: table.schema === 'public' ? table.name : id,
              domain: own?.id ?? table.schema,
              hue: coloured && own !== undefined ? domains.indexOf(own) % HUES : undefined,
              centre: id === centre,
              pinned,
              more: expandable(settings, canvas, id).length,
              fewer: collapsible(settings, canvas, id).length,
            },
          ],
        ]
      }),
    )
  }, [settings, canvas, database, domainOf, domains, coloured, centre])

  // -------------------------------------------------------------------------
  // Changes
  // -------------------------------------------------------------------------

  const fitTo = (ids: readonly string[]): void => setFit({ turn: fit.turn + 1, ids })

  const apply = (next: Canvas, message: string, view: Partial<ExplorerState> = {}): void => {
    history.commit(changed(search, { ...view, canvas: encodeCanvas(database, next) }))
    setStatus(message)
  }

  const added = (next: Canvas): readonly string[] =>
    next.tables.map((table) => table.id).filter((id) => !present.has(id))

  const grow = (next: Canvas, around: readonly string[]): void => {
    const fresh = added(next)
    if (fresh.length === 0) {
      setStatus(present.size >= MAX_CANVAS ? `The canvas holds ${MAX_CANVAS} tables.` : '')
      return
    }
    apply(next, `Added ${plural(fresh.length, 'table')}.`)
    fitTo([...around, ...fresh])
  }

  const select = (id: string, additive: boolean): void => {
    if (additive || multiple) {
      setPicked(selected.includes(id) ? selected.filter((each) => each !== id) : [...selected, id])
      setPeek(false)
      return
    }
    setPicked([id])
    setPeek(true)
  }

  const clear = (): void => {
    setPicked([])
    setPeek(false)
  }

  /** Brings a table into view and opens its details, putting it on the canvas first. */
  const show = (id: string): void => {
    if (!present.has(id)) grow(addTables(settings, canvas, [id], single?.id), [])
    else fitTo([id])
    setPicked([id])
    setPeek(true)
  }

  const expandAll = (ids: readonly string[]): void =>
    grow(
      ids.reduce((next, id) => expand(settings, next, id), canvas),
      ids,
    )
  const collapseAll = (ids: readonly string[]): void => {
    const next = ids.reduce((each, id) => collapse(settings, each, id), canvas)
    const removed = canvas.tables.length - next.tables.length
    if (removed > 0) apply(next, `Removed ${plural(removed, 'table')}.`)
  }
  const hideAll = (ids: readonly string[]): void => {
    if (ids.length === 0) return
    apply(hide(canvas, ids), `Hid ${plural(ids.length, 'table')}.`)
    clear()
  }
  const isolateAll = (ids: readonly string[]): void => {
    if (ids.length === 0) return
    const next = isolate(settings, canvas, ids)
    apply(next, `Showing ${plural(next.tables.length, 'table')}.`)
    fitTo([])
  }
  const isPinned = (ids: readonly string[]): boolean =>
    ids.length > 0 && ids.every((id) => canvas.tables.find((t) => t.id === id)?.pinned === true)
  const togglePin = (ids: readonly string[]): void => {
    const pinned = !isPinned(ids)
    apply(pin(canvas, ids, pinned), pinned ? 'Pinned.' : 'Unpinned.')
  }
  const again = (): void => {
    apply(relayout(settings, canvas), 'Laid out again.')
    fitTo([])
  }
  /** A setting that changes how big tables are or which way they run, so it lays out again. */
  const rearrange = (change: { dir?: 'down' | undefined; cols?: ExplorerState['cols'] }): void => {
    const next = changed(search, change)
    history.commit(
      next.canvas === undefined
        ? next
        : changed(next, {
            canvas: encodeCanvas(database, relayout(settingsOf(database, next), canvas)),
          }),
    )
    fitTo([])
  }
  const restore = (): void => {
    grow(addTables(settings, { ...canvas, hidden: [] }, canvas.hidden), [])
  }

  // -------------------------------------------------------------------------
  // Export
  // -------------------------------------------------------------------------

  const picture = (): { tables: PictureTable[]; edges: readonly Edge[] } => ({
    edges,
    tables: canvas.tables.flatMap((at): PictureTable[] => {
      const own = details.get(at.id)
      if (own === undefined) return []
      return [
        {
          table: own.table,
          title: own.title,
          domain: own.domain,
          tint: own.hue === undefined ? undefined : hueColour(frame.current, own.hue),
          x: at.x,
          y: at.y,
          ...own.shape,
        },
      ]
    }),
  })

  const save = async (format: 'svg' | 'png'): Promise<void> => {
    const { tables, edges: lines } = picture()
    const style = frame.current === null ? undefined : getComputedStyle(frame.current)
    const colour = (name: string): string => style?.getPropertyValue(`--palette-${name}`) ?? ''
    const { svg, width, height } = toSvg(
      database,
      tables,
      lines,
      {
        background: colour('background'),
        surface: colour('surface'),
        raised: colour('surface-raised'),
        border: colour('border-strong'),
        text: colour('foreground'),
        muted: colour('muted'),
      },
      settings.down,
    )
    try {
      download(
        `${database.name}-schema.${format}`,
        format === 'svg'
          ? new Blob([svg], { type: 'image/svg+xml' })
          : await toPng(svg, width, height),
      )
      setStatus(`Downloaded the ${format.toUpperCase()}.`)
    } catch {
      setStatus('The picture could not be made. Try SVG, or fewer tables.')
    }
  }

  const copy = (text: string, what: string): void => {
    void Promise.resolve()
      .then(() => navigator.clipboard.writeText(text))
      .then(
        () => setStatus(`Copied ${what}.`),
        () => setStatus(`Could not copy ${what}.`),
      )
  }

  // -------------------------------------------------------------------------
  // Menus
  // -------------------------------------------------------------------------

  const viewMenu: MenuSection[] = [
    {
      id: 'columns',
      entries: [
        {
          kind: 'choice',
          label: 'Columns',
          value: cols ?? 'auto',
          options: [
            { value: 'auto', label: 'Automatic' },
            { value: 'keys', label: 'Keys' },
            { value: 'all', label: 'All columns' },
            { value: 'none', label: 'Names only' },
          ],
          onValueChange: (value) =>
            rearrange({
              cols: value === 'keys' || value === 'all' || value === 'none' ? value : undefined,
            }),
        },
      ],
    },
    {
      id: 'direction',
      entries: [
        {
          kind: 'choice',
          label: 'Direction',
          value: dir ?? 'right',
          options: [
            { value: 'right', label: 'Left to right' },
            { value: 'down', label: 'Top to bottom' },
          ],
          onValueChange: (value) => rearrange({ dir: value === 'down' ? 'down' : undefined }),
        },
      ],
    },
    {
      id: 'show',
      entries: [
        {
          kind: 'action',
          label: hubs === 'show' ? 'Hide links to hub tables' : 'Show links to hub tables',
          onSelect: () => history.commit(changed(search, { hubs: hubs ? undefined : 'show' })),
        },
        {
          kind: 'action',
          label: coloured ? 'Turn off domain colours' : 'Colour by domain',
          onSelect: () => setColoured(!coloured),
        },
        {
          kind: 'action',
          label: legend ? 'Hide the legend' : 'Show the legend',
          onSelect: () => setLegend(!legend),
        },
        {
          kind: 'action',
          label: `Show hidden tables (${canvas.hidden.length})`,
          disabled: canvas.hidden.length === 0,
          onSelect: restore,
        },
        {
          kind: 'action',
          label: 'Clear the canvas',
          disabled: present.size === 0,
          onSelect: () => {
            apply({ tables: [], hidden: [] }, 'Cleared the canvas.')
            clear()
          },
        },
      ],
    },
  ]

  const shareMenu: MenuSection[] = [
    {
      id: 'share',
      entries: [
        {
          kind: 'action',
          label: 'Copy link to this canvas',
          onSelect: () =>
            copy(
              new URL(hrefFor({ db: database.name, ...search }), window.location.origin).href,
              'the link',
            ),
        },
        {
          kind: 'action',
          label: 'Copy as Mermaid',
          disabled: present.size === 0,
          onSelect: () => {
            const { tables, edges: lines } = picture()
            copy(toMermaid(database, tables, lines), 'the Mermaid diagram')
          },
        },
        {
          kind: 'action',
          label: 'Download PNG',
          disabled: present.size === 0,
          onSelect: () => void save('png'),
        },
        {
          kind: 'action',
          label: 'Download SVG',
          disabled: present.size === 0,
          onSelect: () => void save('svg'),
        },
      ],
    },
  ]

  const openMenu = (table: string | undefined, at: ContextMenuAnchor): void =>
    setMenu({ table, anchor: at, returnTo: document.activeElement })

  const menuSections = (table: string | undefined): ContextMenuSection[] => {
    if (table === undefined) {
      return [
        {
          id: 'canvas',
          entries: [
            {
              kind: 'action',
              id: 'fit',
              label: 'Fit everything',
              shortcut: '0',
              onSelect: () => fitTo([]),
            },
            {
              kind: 'action',
              id: 'layout',
              label: 'Lay out again',
              shortcut: 'L',
              onSelect: again,
            },
            {
              kind: 'action',
              id: 'all',
              label: 'Select every table',
              shortcut: 'Ctrl+A',
              onSelect: () => setPicked([...present]),
            },
            ...(canvas.hidden.length === 0
              ? []
              : [
                  {
                    kind: 'action' as const,
                    id: 'restore',
                    label: `Show hidden tables (${canvas.hidden.length})`,
                    onSelect: restore,
                  },
                ]),
          ],
        },
      ]
    }
    const targets = selected.includes(table) ? selected : [table]
    const one = targets.length === 1 ? database.byId.get(table) : undefined
    const more = targets.reduce((sum, id) => sum + (details.get(id)?.more ?? 0), 0)
    const fewer = targets.reduce((sum, id) => sum + (details.get(id)?.fewer ?? 0), 0)
    return [
      {
        id: 'table',
        label: one === undefined ? plural(targets.length, 'table') : one.id,
        entries:
          one === undefined
            ? []
            : [
                {
                  kind: 'action' as const,
                  id: 'details',
                  label: 'Show details',
                  onSelect: () => show(one.id),
                },
                {
                  kind: 'action' as const,
                  id: 'open',
                  label: 'Open table page',
                  onSelect: () => go({ view: 'table', table: one.id }),
                },
                {
                  kind: 'action' as const,
                  id: 'select',
                  label: selected.includes(one.id)
                    ? 'Remove from the selection'
                    : 'Add to the selection',
                  onSelect: () => select(one.id, true),
                },
              ],
      },
      {
        id: 'arrange',
        entries: [
          {
            kind: 'action',
            id: 'expand',
            label: `Expand (${more})`,
            shortcut: 'E',
            disabledReason: more === 0 ? 'Everything joined is already here.' : undefined,
            onSelect: () => expandAll(targets),
          },
          {
            kind: 'action',
            id: 'collapse',
            label: `Collapse (${fewer})`,
            shortcut: 'C',
            disabledReason: fewer === 0 ? 'Nothing is here only for its sake.' : undefined,
            onSelect: () => collapseAll(targets),
          },
          {
            kind: 'action',
            id: 'pin',
            label: 'Pin in place',
            shortcut: 'P',
            checked: isPinned(targets),
            onSelect: () => togglePin(targets),
          },
          {
            kind: 'action',
            id: 'isolate',
            label: 'Isolate',
            shortcut: 'I',
            onSelect: () => isolateAll(targets),
          },
          {
            kind: 'action',
            id: 'hide',
            label: 'Hide',
            shortcut: 'H',
            onSelect: () => hideAll(targets),
          },
        ],
      },
      {
        id: 'copy',
        entries:
          one === undefined
            ? []
            : [
                {
                  kind: 'action',
                  id: 'name',
                  label: 'Copy name',
                  onSelect: () => copy(quoteTable(one), 'the name'),
                },
                {
                  kind: 'action',
                  id: 'columns',
                  label: 'Copy columns',
                  onSelect: () => copy(columnList(one), 'the columns'),
                },
                {
                  kind: 'action',
                  id: 'sql',
                  label: 'Copy SELECT',
                  onSelect: () => copy(selectSql(one), 'the SELECT'),
                },
              ],
      },
    ]
  }

  const nodeActions: NodeActions = {
    select,
    expand: (id) => expandAll([id]),
    collapse: (id) => collapseAll([id]),
    menu: (id, box) => openMenu(id, { x: box.x, y: box.y, width: box.width, height: box.height }),
  }

  // -------------------------------------------------------------------------
  // Keys
  // -------------------------------------------------------------------------

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const target = event.target as HTMLElement
    // Menus and dialogs are drawn elsewhere but still send their keys here.
    if (!event.currentTarget.contains(target)) return
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || event.altKey) return
    const focused = target.closest('.react-flow__node')?.getAttribute('data-id') ?? undefined
    const targets = selected.length > 0 ? selected : focused === undefined ? [] : [focused]
    const key = event.key.toLowerCase()
    if (event.ctrlKey || event.metaKey) {
      const run =
        key === 'z'
          ? event.shiftKey
            ? history.redo
            : history.undo
          : key === 'y'
            ? history.redo
            : key === 'a'
              ? () => setPicked([...present])
              : undefined
      if (key === 'z' || key === 'y' || key === 'a') event.preventDefault()
      run?.()
      return
    }
    if (key.startsWith('arrow')) {
      if (targets.length === 0) return
      event.preventDefault()
      const step = event.shiftKey ? BIG_STEP : STEP
      const dx = key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0
      const dy = key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0
      const to = new Map(
        canvas.tables
          .filter((table) => targets.includes(table.id))
          .map((table) => [table.id, { x: table.x + dx, y: table.y + dy }]),
      )
      apply(move(canvas, to), 'Moved.')
      return
    }
    const run: Record<string, (() => void) | undefined> = {
      f: () => finder.current?.focus(),
      e: () => expandAll(targets),
      c: () => collapseAll(targets),
      p: () => (targets.length > 0 ? togglePin(targets) : undefined),
      h: () => hideAll(targets),
      delete: () => hideAll(targets),
      i: () => isolateAll(targets),
      l: again,
      0: () => fitTo([]),
      '+': () => void flow.current?.zoomIn({ duration: fitDuration() }),
      '=': () => void flow.current?.zoomIn({ duration: fitDuration() }),
      '-': () => void flow.current?.zoomOut({ duration: fitDuration() }),
      '?': () => setHelp(true),
      escape: selected.length > 0 ? clear : undefined,
    }
    const action = run[key]
    if (action === undefined) return
    event.preventDefault()
    event.stopPropagation()
    action()
  }

  // -------------------------------------------------------------------------
  // Drawing
  // -------------------------------------------------------------------------

  const title =
    arranged !== undefined
      ? 'Canvas'
      : centre !== undefined
        ? `Around ${centre}`
        : domain !== undefined
          ? `Domain ${domain.id}`
          : 'Graph'

  const legendDomains = [
    ...new Map(
      [...details.values()].flatMap((own) =>
        own.hue === undefined ? [] : [[own.domain, own.hue] as const],
      ),
    ),
  ].toSorted(([a], [b]) => a.localeCompare(b))

  const workbench = (full: boolean) => (
    // The shortcuts answer to keys from anywhere inside the group, on controls of their own.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      ref={frame}
      role="group"
      aria-label="Canvas and its controls"
      onKeyDown={onKeyDown}
      data-expanded={full}
      className="flex min-w-0 flex-col gap-2 data-[expanded=true]:min-h-0 data-[expanded=true]:grow"
    >
      <Toolbar
        database={database}
        domains={domains}
        domain={domain?.id ?? ''}
        present={present}
        finderRef={finder}
        onPick={show}
        onDomain={(value) => go({ view: 'graph', ...(value === '' ? {} : { domain: value }) })}
        onUndo={history.undo}
        onRedo={history.redo}
        onRelayout={again}
        multiple={multiple}
        onMultiple={() => setMultiple(!multiple)}
        view={viewMenu}
        share={shareMenu}
        onHelp={() => setHelp(true)}
      />
      <div
        role="group"
        aria-label="Graph of tables"
        data-expanded={full}
        className="relative h-[68svh] min-h-112 w-full overflow-hidden rounded-lg border border-border bg-background data-[expanded=true]:h-auto data-[expanded=true]:min-h-0 data-[expanded=true]:grow"
      >
        <NodeActionsContext value={nodeActions}>
          <GraphCanvas
            database={database}
            canvas={canvas}
            details={details}
            edges={edges}
            selected={selectedSet}
            path={path}
            centre={centre}
            fit={fit}
            onSelect={select}
            onClear={clear}
            onMove={(to) => apply(move(canvas, to), 'Moved.')}
            onExpand={(id) => expandAll([id])}
            onMenu={(id, point) => openMenu(id, { ...point, width: 0, height: 0 })}
            onFlow={(instance) => {
              flow.current = instance
            }}
            expanded={full}
            down={settings.down}
          />
        </NodeActionsContext>
        {present.size === 0 ? (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 p-6 text-center">
            <p className="text-sm font-medium text-foreground">The canvas is empty</p>
            <p className="max-w-sm text-xs text-muted">
              Find a table above to put it here, then expand it to bring in what it is joined to.
            </p>
          </div>
        ) : null}
        {legend ? <Legend domains={legendDomains} onClose={() => setLegend(false)} /> : null}
        {peek && single !== undefined ? (
          <PeekPanel
            key={single.id}
            database={database}
            table={single}
            domain={details.get(single.id)?.domain ?? single.schema}
            present={present}
            pinned={isPinned([single.id])}
            actions={{
              close: () => setPeek(false),
              show,
              expand:
                (details.get(single.id)?.more ?? 0) > 0 ? () => expandAll([single.id]) : undefined,
              collapse:
                (details.get(single.id)?.fewer ?? 0) > 0
                  ? () => collapseAll([single.id])
                  : undefined,
              pin: () => togglePin([single.id]),
              hide: () => hideAll([single.id]),
              isolate: () => isolateAll([single.id]),
            }}
          />
        ) : null}
        {selected.length > 1 ? (
          <SelectionBar
            database={database}
            selected={selected}
            steps={join.steps}
            unreached={join.unreached}
            missing={missing}
            onAddMissing={() => grow(addTables(settings, canvas, missing), selected)}
            onIsolate={() => isolateAll([...selected, ...pathTables])}
            onHide={() => hideAll(selected)}
            onClear={clear}
          />
        ) : null}
      </div>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
        <span>
          {plural(present.size, 'table')}, {plural(edges.length, 'link')}
        </span>
        {hiddenHubEdges > 0 ? (
          <button
            type="button"
            onClick={() => history.commit(changed(search, { hubs: 'show' }))}
            className={chipStyle()}
          >
            Show {plural(hiddenHubEdges, 'hidden hub link')}
          </button>
        ) : null}
        <span role="status" className="text-foreground">
          {status}
        </span>
        <span className="ms-auto max-md:hidden">
          Click a table for details, Shift-click to join. Press ? for shortcuts.
        </span>
      </p>
      <Shortcuts open={help} onOpenChange={setHelp} />
      {menu === undefined ? null : (
        <ContextMenu
          open
          label={menu.table ?? 'Canvas'}
          anchor={menu.anchor}
          sections={menuSections(menu.table)}
          presentation={narrow ? 'sheet' : 'menu'}
          onOpenChange={(open) => {
            if (!open) setMenu(undefined)
          }}
          onCloseFocus={() => {
            if (menu.returnTo instanceof HTMLElement) menu.returnTo.focus()
          }}
        />
      )}
    </div>
  )

  return (
    <section aria-labelledby="schema-graph" className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3
          id="schema-graph"
          tabIndex={-1}
          className="text-base font-semibold break-all text-foreground"
        >
          {title}
        </h3>
        <Dialog
          title={`Canvas of ${database.name}`}
          open={expanded}
          onOpenChange={setExpanded}
          trigger={
            <Button variant={narrow ? 'primary' : 'secondary'} size="sm">
              {narrow ? 'Open canvas' : 'Full screen'}
            </Button>
          }
          className="flex h-[calc(100dvh-1rem)] max-h-none w-[calc(100vw-1rem)] max-w-none flex-col p-3"
        >
          <div className="flex h-[calc(100dvh-5rem)] flex-col">{workbench(true)}</div>
        </Dialog>
      </div>
      {narrow || expanded ? null : workbench(false)}
      {omitted > 0 ? (
        <Callout tone="info" title={`${plural(omitted, 'table')} left out`}>
          Only {present.size} tables are drawn at first. Expand a table to bring in more.
        </Callout>
      ) : null}
      {present.size === 0 ? null : (
        <GraphList
          tables={[...present].toSorted(
            (a, b) => Number(b === centre) - Number(a === centre) || a.localeCompare(b),
          )}
          edges={edges}
          open={narrow}
        />
      )}
    </section>
  )
}

/** A domain's colour as the page's stylesheet has it, for a picture drawn outside the page. */
function hueColour(within: HTMLElement | null, hue: number): string | undefined {
  if (within === null) return undefined
  const probe = document.createElement('span')
  probe.dataset['hue'] = String(hue)
  within.append(probe)
  const colour = getComputedStyle(probe).getPropertyValue('--schema-hue').trim()
  probe.remove()
  return colour === '' ? undefined : colour
}

/** The same graph as text, for a narrow screen, a screen reader or anybody who prefers it. */
function GraphList({
  tables,
  edges,
  open,
}: {
  readonly tables: readonly string[]
  readonly edges: readonly Edge[]
  readonly open: boolean
}) {
  return (
    <details open={open} className="rounded-lg border border-border px-4 py-2.5">
      <summary className="cursor-pointer text-sm font-medium text-foreground">
        Read as a list ({plural(tables.length, 'table')})
      </summary>
      <ul className="mt-2 flex flex-col gap-2 text-xs">
        {tables.map((id) => {
          const out = edges.filter((edge) => edge.from === id)
          return (
            <li key={id}>
              <ViewLink to={{ view: 'table', table: id }}>{id}</ViewLink>
              {out.length === 0 ? null : (
                <ul className="ms-4 text-muted">
                  {out.map((edge) => (
                    <li key={edge.id} className="break-all">
                      {edge.columns.join(', ')} references {edge.to} (
                      {edge.targetColumns.join(', ')})
                    </li>
                  ))}
                </ul>
              )}
            </li>
          )
        })}
      </ul>
    </details>
  )
}
