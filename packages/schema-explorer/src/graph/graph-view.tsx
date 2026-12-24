/**
 * The canvas and everything done on it. The arrangement lives in the view
 * state, so a canvas is a link; what is selected or open is this view's own.
 */
import type { ReactFlowInstance } from '@xyflow/react'
import { useCallback, useMemo, useRef, useState, type KeyboardEvent } from 'react'

import {
  Button,
  ContextMenu,
  Dialog,
  useNarrowScreen,
  type ContextMenuAnchor,
  type ContextMenuSection,
  type MenuSection,
} from '@quill/ui'

import { writeClipboard } from '../clipboard.ts'
import { ColumnPairs, Name } from '../column-pairs.tsx'
import { CORE, domainName, domainOfTables, STANDALONE, type Domain } from '../grouping.ts'
import type { Database } from '../model.ts'
import { linkClass, useGoToView, useNavigation, ViewLink } from '../navigation.tsx'
import { joinTree } from '../path.ts'
import { plural } from '../plural.ts'
import { columnList, quoteTable, selectSql } from '../sql.ts'
import { chipStyle } from '../styles.ts'
import { changed, type ExplorerState } from '../view-state.ts'
import {
  addTables,
  arrangeInput,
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
  nudge,
  pin,
  relayout,
  settingsOf,
  settle,
  shapes,
  type Canvas,
  type Settings,
} from './canvas.ts'
import { download, toMermaid, toPng, toSvg, type PictureTable } from './export.ts'
import { fitDuration, GraphCanvas, type FitRequest, type TableDetails } from './graph-canvas.tsx'
import type { Edge } from './graph.ts'
import { arrange, recent } from './route/engine.ts'
import type { Route } from './route/path.ts'
import { routesFor, type Card } from './route/routes.ts'
import { useArrangement } from './route/use-arrangement.ts'
import { Legend, Shortcuts } from './help.tsx'
import { PeekPanel } from './peek-panel.tsx'
import { TableCards } from './table-cards.tsx'
import type { RelationLine } from './relation-edge.tsx'
import { SelectionBar } from './selection-bar.tsx'
import { NodeActionsContext, type NodeActions, type TableNode } from './table-node.tsx'
import { TableFinder } from './table-finder.tsx'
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
  const described = useMemo(
    () => canvasOf(settings, { canvas: arranged, domain: domainId, depth }, domains),
    [settings, arranged, domainId, depth, domains],
  )
  const { omitted } = described
  const domainOf = useMemo(() => domainOfTables(domains), [domains])
  const groupOf = useCallback((id: string) => domainOf.get(id)?.id ?? '', [domainOf])
  const input = useMemo(
    () => arrangeInput(settings, described.canvas, groupOf),
    [settings, described, groupOf],
  )
  const arrangement = useArrangement(input)
  const canvas = useMemo(
    () =>
      described.unplaced && arrangement !== undefined
        ? relayout(settings, described.canvas, arrangement)
        : // A link, or a change of what a table lists, can put one against another.
          settle(settings, described.canvas),
    [settings, described, arrangement],
  )
  const waiting = described.unplaced && arrangement === undefined
  // What a layout that arrives late must still be about.
  const latest = useRef(search)
  latest.current = search
  const centre = settings.centre
  const domain = centre === undefined ? domains.find((item) => item.id === domainId) : undefined
  const present = useMemo(() => new Set(canvas.tables.map((table) => table.id)), [canvas])

  const [picked, setPicked] = useState<readonly string[]>([])
  const [peek, setPeek] = useState(false)
  const [multiple, setMultiple] = useState(false)
  const [status, setStatus] = useState('')
  const [fit, setFit] = useState<FitRequest & { readonly from?: string }>({ turn: 0, ids: [] })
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
              domain: own === undefined ? table.schema : domainName(own),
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

  // A new array each render, the same lines: routed again only when one changes.
  const lineKey = edges.map((edge) => edge.id).join(' ')
  const routes = useMemo(() => {
    const cards = new Map<string, Card>(
      canvas.tables.flatMap(({ id, x, y }): [string, Card][] => {
        const shape = details.get(id)?.shape
        return shape === undefined
          ? []
          : [[id, { x, y, width: shape.width, height: shape.height, columns: shape.columns }]]
      }),
    )
    return waiting
      ? new Map<string, Route>()
      : routesFor(cards, edges, arrangement === undefined ? recent() : [arrangement, ...recent()])
    // `edges` is read through `lineKey`.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [canvas, details, lineKey, arrangement, waiting])

  // -------------------------------------------------------------------------
  // Changes
  // -------------------------------------------------------------------------

  // What is drawn is in the address, which changes after the press that asked.
  const drawing = `${hubs ?? ''} ${arranged ?? ''}`
  const fitTo = (ids: readonly string[]): void => setFit({ turn: fit.turn + 1, ids, pending: true })
  /** A fit of what a change draws, made once the change has arrived. */
  const fitChange = (ids: readonly string[]): void =>
    setFit({ turn: fit.turn + 1, ids, pending: true, from: drawing })
  const due = fit.from === drawing ? { turn: fit.turn - 1, ids: [] } : fit

  /**
   * A table removed, or a button disabled by its own press, takes focus to the
   * page, where the canvas hears no keys; it goes to the canvas instead.
   */
  const keepFocus = (): void => {
    const at = document.activeElement
    if (at === document.body || at?.closest('.react-flow__node') != null) {
      frame.current?.focus({ preventScroll: true })
    }
  }

  const apply = (next: Canvas, message: string, view: Partial<ExplorerState> = {}): void => {
    const gone = document.activeElement?.closest('.react-flow__node')?.getAttribute('data-id')
    if (gone != null && !next.tables.some((table) => table.id === gone)) keepFocus()
    history.commit(changed(search, { ...view, canvas: encodeCanvas(database, next) }))
    setStatus(message)
  }

  /** Undo or redo, saying so, as the change it reverses was said. */
  const step = (run: (() => void) | undefined, message: string): (() => void) | undefined =>
    run === undefined
      ? undefined
      : () => {
          run()
          setStatus(message)
          // The button pressed may now be disabled, or the focused table gone.
          frame.current?.focus({ preventScroll: true })
        }
  const undo = step(history.undo, 'Undone.')
  const redo = step(history.redo, 'Redone.')

  const added = (next: Canvas): readonly string[] =>
    next.tables.map((table) => table.id).filter((id) => !present.has(id))

  const grow = (next: Canvas, around: readonly string[]): void => {
    const fresh = added(next)
    if (fresh.length === 0) {
      setStatus(present.size >= MAX_CANVAS ? `The canvas holds ${MAX_CANVAS} tables.` : '')
      return
    }
    apply(next, `Added ${plural(fresh.length, 'table')}.`)
    fitChange([...around, ...fresh])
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
    fitChange([])
  }
  const isPinned = (ids: readonly string[]): boolean =>
    ids.length > 0 && ids.every((id) => canvas.tables.find((t) => t.id === id)?.pinned === true)
  const togglePin = (ids: readonly string[]): void => {
    const pinned = !isPinned(ids)
    apply(pin(canvas, ids, pinned), pinned ? 'Pinned.' : 'Unpinned.')
  }
  /** Lays out, then does `then` unless the view has moved on meanwhile. */
  const laidOut = (next: Settings, then: (laid: Canvas) => void): void => {
    const asked = latest.current
    void arrange(arrangeInput(next, canvas, groupOf)).then((found) => {
      if (latest.current === asked) then(relayout(next, canvas, found))
    })
  }
  const again = (): void => {
    laidOut(settings, (laid) => {
      apply(laid, 'Laid out again.')
      fitTo([])
    })
  }
  /** A setting that changes how big tables are or which way they run, so it lays out again. */
  const rearrange = (change: { dir?: 'down' | undefined; cols?: ExplorerState['cols'] }): void => {
    const next = changed(search, change)
    if (next.canvas === undefined) {
      history.commit(next)
      fitTo([])
      return
    }
    laidOut(settingsOf(database, next), (laid) => {
      history.commit(changed(next, { canvas: encodeCanvas(database, laid) }))
      fitTo([])
    })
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
        accent: colour('accent'),
        onAccent: colour('accent-foreground'),
        foreign: colour('warning-ink'),
      },
      routes,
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
    void writeClipboard(() => text).then((copied) =>
      setStatus(copied ? `Copied ${what}.` : `Could not copy ${what}.`),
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
          onSelect: () => {
            history.commit(changed(search, { hubs: hubs ? undefined : 'show' }))
            fitChange([])
          },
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
            ? redo
            : undo
          : key === 'y'
            ? redo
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
      const size = event.shiftKey ? BIG_STEP : STEP
      const dx = key === 'arrowleft' ? -size : key === 'arrowright' ? size : 0
      const dy = key === 'arrowup' ? -size : key === 'arrowdown' ? size : 0
      apply(nudge(settings, canvas, new Set(targets), dx, dy), 'Moved.')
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
          ? `Domain ${domainName(domain)}`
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
      // A drag, or a press on a table's rows, leaves focus behind: take it, so keys are heard.
      tabIndex={-1}
      onPointerDownCapture={(event) => {
        const control = (event.target as Element).closest('button, input, a, summary, [role=menu]')
        if (control === null) event.currentTarget.focus({ preventScroll: true })
      }}
      data-expanded={full}
      className="flex min-h-0 min-w-0 grow flex-col"
    >
      <div
        role="group"
        aria-label="Graph of tables"
        data-expanded={full}
        className="relative min-h-112 w-full grow overflow-hidden bg-background data-[expanded=true]:rounded-lg data-[expanded=true]:border data-[expanded=true]:border-border"
      >
        {waiting ? (
          <p className="absolute inset-0 flex items-center justify-center text-sm text-muted">
            Laying out {plural(present.size, 'table')}…
          </p>
        ) : (
          <NodeActionsContext value={nodeActions}>
            <GraphCanvas
              database={database}
              canvas={canvas}
              details={details}
              edges={edges}
              selected={selectedSet}
              path={path}
              centre={centre}
              fit={due}
              onFitted={() => setFit((asked) => ({ ...asked, pending: false }))}
              onSelect={select}
              onClear={clear}
              onMove={(to) =>
                apply(settle(settings, move(canvas, to), new Set(to.keys())), 'Moved.')
              }
              onExpand={(id) => expandAll([id])}
              onMenu={(id, point) => openMenu(id, { ...point, width: 0, height: 0 })}
              onFlow={(instance) => {
                flow.current = instance
              }}
              expanded={full}
              routes={routes}
            />
          </NodeActionsContext>
        )}
        <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex flex-col items-start gap-1.5">
          <Toolbar
            database={database}
            domains={domains}
            present={present}
            finderRef={finder}
            onPick={show}
            onDomain={(value) => go({ view: 'graph', ...(value === '' ? {} : { domain: value }) })}
            onUndo={undo}
            onRedo={redo}
            onRelayout={again}
            multiple={multiple}
            onMultiple={() => setMultiple(!multiple)}
            view={viewMenu}
            share={shareMenu}
            onHelp={() => setHelp(true)}
          />
          <p
            data-empty={present.size === 0}
            className="pointer-events-auto flex max-w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-background/85 px-2 py-1 text-xs text-muted data-[empty=true]:sr-only"
          >
            <span className="min-w-0 break-words">
              <strong className="font-semibold text-foreground">{title}</strong> ·{' '}
              {plural(present.size, 'table')}, {plural(edges.length, 'link')}
            </span>
            {hiddenHubEdges > 0 ? (
              <button
                type="button"
                onClick={() => {
                  history.commit(changed(search, { hubs: 'show' }))
                  // The tables it brings can land outside the view, on a phone above all.
                  fitChange([])
                }}
                className={linkClass}
              >
                Show {plural(hiddenHubEdges, 'hidden hub link')}
              </button>
            ) : null}
            {omitted > 0 ? (
              <span>{plural(omitted, 'table')} left out. Expand a table to bring in more.</span>
            ) : null}
            <span role="status" className="text-foreground">
              {status}
            </span>
          </p>
        </div>
        {present.size === 0 ? (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
            <div>
              <p className="text-base font-semibold text-foreground">The canvas is empty</p>
              <p className="max-w-sm text-xs text-muted">
                Add a table with the field above and expand it, or start from a domain.
              </p>
            </div>
            <StartingPoints domains={domains} />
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
            if (menu.returnTo instanceof HTMLElement && menu.returnTo.isConnected) {
              menu.returnTo.focus()
            } else keepFocus()
          }}
        />
      )}
    </div>
  )

  const listed = [...present].toSorted(
    (a, b) => Number(b === centre) - Number(a === centre) || a.localeCompare(b),
  )
  const fullScreen = (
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
  )

  return (
    <section aria-labelledby="schema-graph" className="relative flex min-h-0 min-w-0 grow flex-col">
      <h3 id="schema-graph" tabIndex={-1} className="sr-only">
        {title}
      </h3>
      {narrow ? (
        // A phone is too small for a drawing with words in it: the same tables as cards.
        <div className="flex flex-col gap-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="min-w-0 text-sm font-semibold break-all text-foreground">{title}</p>
            {fullScreen}
          </div>
          {expanded ? null : (
            <TableFinder
              database={database}
              domains={domains}
              present={present}
              onPick={(id) => go({ view: 'graph', table: id })}
              onDomain={(value) => go({ view: 'graph', domain: value })}
              inputRef={finder}
            />
          )}
          {present.size === 0 ? (
            <StartingPoints domains={domains} />
          ) : (
            <TableCards
              database={database}
              tables={listed}
              edges={edges}
              centre={centre}
              domains={domainOf}
            />
          )}
        </div>
      ) : (
        <>
          <div className="relative flex min-h-0 grow flex-col">
            {expanded ? null : workbench(false)}
            {/* Kept while the dialog is open: it is what focus returns to. */}
            <div
              data-state={expanded ? 'open' : 'closed'}
              className="absolute start-14 bottom-4 z-10 data-[state=open]:invisible"
            >
              {fullScreen}
            </div>
          </div>
        </>
      )}
      {present.size === 0 ? null : <GraphList tables={listed} edges={edges} />}
    </section>
  )
}

const STARTING_POINTS = 6

/** The largest domains, for somebody who does not know a table to ask for. */
function StartingPoints({ domains }: { readonly domains: readonly Domain[] }) {
  return (
    <ul
      aria-label="Start from a domain"
      className="pointer-events-auto flex max-w-lg flex-wrap justify-center gap-1.5"
    >
      {domains
        .filter((domain) => domain.label !== STANDALONE && domain.label !== CORE)
        .toSorted((left, right) => right.tables.length - left.tables.length)
        .slice(0, STARTING_POINTS)
        .map((domain) => (
          <li key={domain.id}>
            <ViewLink to={{ view: 'graph', domain: domain.id }} className={chipStyle()}>
              {domainName(domain)} ({domain.tables.length})
            </ViewLink>
          </li>
        ))}
    </ul>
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

/** The same graph as text, for a screen reader or anybody who prefers it. */
function GraphList({
  tables,
  edges,
}: {
  readonly tables: readonly string[]
  readonly edges: readonly Edge[]
}) {
  return (
    <details className="max-h-60 shrink-0 overflow-y-auto border-t border-border px-4 py-1.5 sm:px-6">
      <summary className="cursor-pointer text-xs text-muted">
        Read as a list ({plural(tables.length, 'table')})
      </summary>
      <ul className="mt-2 flex flex-col divide-y divide-border text-xs">
        {tables.map((id) => {
          const out = edges.filter((edge) => edge.from === id)
          return (
            <li key={id} className="flex flex-col gap-1 py-2">
              <ViewLink
                to={{ view: 'table', table: id }}
                className="w-fit max-w-full font-semibold"
              >
                <span className="font-mono wrap-break-word">
                  <Name>{id}</Name>
                </span>
              </ViewLink>
              {out.length === 0 ? null : (
                <ul className="ms-3 flex flex-col gap-1.5">
                  {out.map((edge) => (
                    <li key={edge.id} className="flex flex-col gap-0.5">
                      <span className="wrap-break-word text-body">
                        References{' '}
                        <code>
                          <Name>{edge.to}</Name>
                        </code>
                      </span>
                      <ColumnPairs columns={edge.columns} targetColumns={edge.targetColumns} />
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
