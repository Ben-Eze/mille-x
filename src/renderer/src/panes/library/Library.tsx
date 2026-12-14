// P2 · Library: everything you've saved, as a list (P2.3), your Journeys (P1.8: what you followed, by session), or
// the Map (P1: Around one paper, or Everything).
// Add (P2.1), filters (P2.2), drawer (P2.4), duplicates (P2.5), bulk actions, scope (PR.3).
// P2.5 one work, one item: a paper can be a link (light reading), a PDF (offline, highlights), or both.
// P2.3 columns: Last opened (the default sort, most recent first) and widths you drag, remembered on this computer.
import { useMemo, useState, type ReactNode } from 'react'
import type { Item, Status } from '@shared/types'
import { duplicatePairs, keeper, type DupPair } from '@shared/dupes'
import { byLastOpened, openedTimes } from '@shared/opened'
import { pastWhen, whenLabel } from '@shared/when'
import { PaneHeader, usePaneCtx } from '../PaneFrame'
import { useStore } from '@/state/store'
import { api, authorsShort, itemById, shortLabel, useData } from '@/state/data'
import { openItem, openUrl } from '@/state/open'
import { PAPER_STYLES } from '@shared/blankPdf'
import { pretty } from '@/state/env'
import { run } from '@/commands/registry'
import { Menu, Seg } from '@/components/ui'
import { STATUS_COLOURS, TYPE_LABEL } from '@/components/colours'
import { IconText } from '@/components/icons'
import { WebView, depthOf, treeOrder } from '../map/Map'
import { onCtx } from '@/components/ContextMenu'
import { deleteItem } from '@/state/trash'
import { renameItem } from '@/components/RenameItem'
import { copyItemRef, dragItemRef } from '@/components/SmartChips'
import { Journeys } from '../map/Journeys'

const isDoc = (r: Item): boolean => r.type === 'paper' || r.type === 'pdf' || r.type === 'web'

const FILTERS: [string, (r: Item, dups: Set<string>) => boolean][] = [
  ['All', () => true],
  ['Papers', (r) => r.type === 'paper' || r.type === 'pdf'],
  ['Web', (r) => r.type === 'web'],
  ['Video', (r) => r.type === 'video'],
  ['Repos', (r) => r.type === 'repo'],
  ['Snippets', (r) => r.type === 'snippet'],
  ['Unread', (r) => r.status === 'unread'],
  ['Reading', (r) => r.status === 'reading'],
  ['Key', (r) => r.status === 'key'],
  ['From phone', (r) => r.tags.includes('phone')],
  ['With PDF', (r) => !!r.file],
  ['Link only', (r) => isDoc(r) && !!r.url && !r.file],
  ['Duplicates', (r, d) => d.has(r.id)]
]

type Sort = 'opened' | 'added' | 'title' | 'year' | 'status' | 'tree'

/** P2.3 resizable columns: default widths (px); Title takes the rest until you drag it. */
type Col = 'title' | 'authors' | 'year' | 'opened' | 'type' | 'has' | 'from' | 'key'
const COL_W: Record<Col, number | undefined> = { title: undefined, authors: 120, year: 50, opened: 114, type: 84, has: 80, from: 140, key: 140 }
const COL_MIN = 44
const COLS_KEY = 'millex.libraryCols'
const loadCols = (): Partial<Record<Col, number>> => {
  try {
    const v = JSON.parse(localStorage.getItem(COLS_KEY) ?? '{}') as Partial<Record<Col, number>>
    return v && typeof v === 'object' ? v : {}
  } catch {
    return {}
  }
}
const saveCols = (v: Partial<Record<Col, number>>): void => {
  try {
    localStorage.setItem(COLS_KEY, JSON.stringify(v))
  } catch {
    /* private window */
  }
}

/** Pairs the user said aren't the same work (this computer). */
const NOT_DUPES = 'millex.notDupes'
const loadNotDupes = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(NOT_DUPES) ?? '[]') as string[]
  } catch {
    return []
  }
}
const pairKey = (p: DupPair): string => [p.keep.id, p.drop.id].sort().join('|')

async function merge(keep: Item, drop: Item): Promise<void> {
  const r = await api<{ item: Item; notes: number }>('item:merge', keep.id, drop.id)
  const has = [r.item.url && 'link', r.item.file && 'PDF'].filter(Boolean).join(' + ')
  useStore.getState().toast(`Merged into ${shortLabel(r.item)}${has ? ` · ${has}` : ''}${r.notes ? ` · ${r.notes} note(s) re-cited` : ''}`, 'ok')
}

export function Library(): ReactNode {
  const st = useStore((s) => s.panes.library)
  const set = (patch: Partial<typeof st>): void => useStore.getState().setPane('library', patch)
  const data = useData((s) => s.data)
  const ctx = usePaneCtx()
  const toast = useStore.getState().toast
  const [checked, setChecked] = useState<string[]>([])
  const [sort, setSort] = useState<Sort>('opened')
  const [cols, setCols] = useState(loadCols)
  const [q, setQ] = useState('')
  const [dropOver, setDropOver] = useState(false)
  const [notDupes, setNotDupes] = useState<string[]>(loadNotDupes)

  const pool = st.scope === 'all' ? data?.allItems ?? [] : data?.items ?? []
  const times = useMemo(() => openedTimes(data?.allItems ?? [], data?.trails), [data])
  const pairs = useMemo(() => duplicatePairs(pool).filter((p) => !notDupes.includes(pairKey(p))), [pool, notDupes])
  const dupIds = useMemo(() => new Set(pairs.flatMap((p) => [p.keep.id, p.drop.id])), [pairs])
  const f = FILTERS.find(([n]) => n === st.filter)?.[1] ?? (() => true)
  const matching = pool.filter((r) => f(r, dupIds) && (!q || `${r.title} ${r.authors.join(' ')} ${r.key ?? ''} ${r.tags.join(' ')} ${r.year ?? ''}`.toLowerCase().includes(q.toLowerCase())))
  const rows =
    sort === 'tree'
      ? treeOrder(matching)
      : sort === 'opened'
        ? matching.sort(byLastOpened(times))
        : matching.sort((a, b) => (sort === 'title' ? a.title.localeCompare(b.title) : sort === 'year' ? (b.year ?? 0) - (a.year ?? 0) : sort === 'status' ? a.status.localeCompare(b.status) : b.added.localeCompare(a.added)))
  const sel = st.sel ? itemById(st.sel) : undefined
  const members = new Set(data?.project.members ?? [])
  const view = st.view === 'tree' ? 'journeys' : st.view ?? 'list'

  const bulk = async (patch: Partial<Item>): Promise<void> => {
    await Promise.all(checked.map((id) => api('item:update', id, patch)))
    toast(`Updated ${checked.length} items`, 'ok')
  }
  const notSame = (p: DupPair): void => {
    const next = [...notDupes, pairKey(p)]
    setNotDupes(next)
    try {
      localStorage.setItem(NOT_DUPES, JSON.stringify(next))
    } catch {
      /* private window */
    }
  }

  const onDrop = async (e: React.DragEvent): Promise<void> => {
    e.preventDefault()
    setDropOver(false)
    const files = [...e.dataTransfer.files]
    if (files.length && window.millex) {
      for (const file of files) await api('ingest:file', window.millex.pathForFile(file), {})
      toast(`Added ${files.length} file${files.length > 1 ? 's' : ''} · copied into papers/`, 'ok')
      return
    }
    const text = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain')
    if (text) useStore.getState().open({ id: 'capture', props: { value: text } })
  }

  // P2.3: columns shown at this width, their widths, and dragging a header's right border to resize it.
  const shown = ['title', ...(ctx.narrow ? [] : ['authors']), 'year', 'opened', 'type', 'has', ...(ctx.width > 1000 ? ['from'] : []), ...(ctx.width > 1100 ? ['key'] : [])] as Col[]
  const widthOf = (c: Col): number | undefined => cols[c] ?? COL_W[c]
  const titleFixed = cols.title !== undefined
  const fixedSum = 34 + 28 + shown.reduce((n, c) => n + (widthOf(c) ?? 0), 0)
  const resize = (e: React.PointerEvent, c: Col): void => {
    e.preventDefault()
    e.stopPropagation()
    const th = (e.currentTarget as HTMLElement).parentElement!
    const x0 = e.clientX
    const w0 = th.getBoundingClientRect().width
    let next = cols
    const move = (m: PointerEvent): void => {
      next = { ...cols, [c]: Math.max(COL_MIN, Math.round(w0 + m.clientX - x0)) }
      setCols(next)
    }
    const up = (): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      document.body.classList.remove('col-resizing')
      saveCols(next)
    }
    document.body.classList.add('col-resizing')
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  const resetCol = (c: Col): void => {
    const rest = { ...cols }
    delete rest[c]
    setCols(rest)
    saveCols(rest)
  }
  const H = ({ c, k, tip, children }: { c: Col; k?: Sort; tip?: string; children: ReactNode }): ReactNode => (
    <th style={{ width: widthOf(c), cursor: k ? 'pointer' : undefined }} title={tip} aria-sort={k && sort === k ? 'descending' : undefined} onClick={k ? () => setSort(k) : undefined}>
      {children}{k && sort === k ? ' ▾' : ''}
      <span className="col-grip" role="separator" aria-orientation="vertical" aria-label="Resize column" title="Drag to resize · double-click: default width" onPointerDown={(e) => resize(e, c)} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => { e.stopPropagation(); resetCol(c) }} />
    </th>
  )
  const checkedItems = checked.map((id) => itemById(id)).filter((x): x is Item => !!x)

  return (
    <>
      <PaneHeader
        title="Library"
        chip={`${data?.items.length ?? 0} items${data?.notes.length ? ` · ${data.notes.length} notes` : ''}`}
        research={false}
        spec="P2"
        actions={
          <Menu
            align="right"
            width={280}
            trigger={(open) => (
              <button className="btn pri" data-spec-id="P2.1" title="Add a paper, link, file…" onClick={open}><IconText icon="plus" label="Add" /> ▾</button>
            )}
          >
            {(close) => (
              <>
                <div className="menu-item" onClick={() => { run('capture.quick'); close() }}>Paste URL / DOI / arXiv id…</div>
                <div className="menu-item" onClick={async () => { close(); const r = await api<Item[]>('ingest:pickFiles'); if (r.length) toast(`Added ${r.length} file(s)`, 'ok') }}>Add local files…</div>
                <div className="menu-item" onClick={async () => { close(); const n = await api<number>('ingest:importBib'); if (n) toast(`Imported ${n} entries`, 'ok') }}>Import .bib (Zotero, Research Rabbit)…</div>
                {/* P2.6 · paper to write on (the iPad's Pencil, ink here): a PDF in papers\, opened in the Reader */}
                <div style={{ height: 1, background: 'var(--line)', margin: '4px 2px' }} />
                <div className="muted" style={{ fontSize: 11, padding: '4px 10px 2px' }}>New paper to write on</div>
                <div className="row-flex" data-spec-id="P2.6" style={{ gap: 6, padding: '4px 10px 8px' }}>
                  {PAPER_STYLES.map((p) => (
                    <button key={p.id} className="btn grow" onClick={async () => { close(); const it = await api<Item>('ingest:blank', p.id); openItem(it) }}>{p.label}</button>
                  ))}
                </div>
              </>
            )}
          </Menu>
        }
      />
      <div className="toolbar">
        <Seg spec="P1.1" options={['list', 'journeys', 'web'] as const} value={view} onChange={(v) => set({ view: v })} labels={{ list: <IconText icon="list" label="List" />, journeys: <IconText icon="feet" label="Journeys" />, web: <IconText icon="graph" label="Web" /> }} titles={{ list: 'List · L', journeys: 'Journeys: what you followed, by session · J', web: 'Web: the graph of your papers · W' }} />
        <Seg spec="PR.3" options={['project', 'all'] as const} value={st.scope} onChange={(v) => set({ scope: v })} labels={{ project: ctx.tbNarrow ? 'Project' : `This project · ${data?.items.length ?? 0}`, all: ctx.tbNarrow ? 'All' : `All projects · ${data?.allItems.length ?? 0}` }} />
        {view === 'list' && <input className="fld" style={{ maxWidth: 240, padding: '4px 9px' }} placeholder="Filter by title, author, key, tag" value={q} onChange={(e) => setQ(e.target.value)} />}
        <span className="grow" />
        {view === 'list' && checked.length > 0 && (
          <>
            <span className="muted" style={{ fontSize: 12 }}>{checked.length} selected</span>
            {checkedItems.length === 2 && (
              <button
                className="btn"
                data-spec-id="P2.5"
                title="The same work saved twice (e.g. a link and a PDF): make it one item with both"
                onClick={() => { const [k, d] = keeper(checkedItems[0], checkedItems[1]); void merge(k, d).then(() => setChecked([])) }}
              >
                Merge into one
              </button>
            )}
            <Menu width={150} trigger={(o) => <button className="btn" title="Set the status" onClick={o}><IconText icon="status" label="Status" /> ▾</button>}>
              {(close) => (['unread', 'reading', 'read', 'key'] as Status[]).map((s) => <div key={s} className="menu-item" onClick={() => { void bulk({ status: s }); close() }}><span className="dot" style={{ background: STATUS_COLOURS[s] }} />{s}</div>)}
            </Menu>
            <button className="btn" onClick={() => { const t = prompt('Add tag'); if (t) checked.forEach((id) => { const it = itemById(id); if (it) void api('item:update', id, { tags: [...new Set([...it.tags, t])] }) }) }}>Tag</button>
            {st.scope === 'project' && <button className="btn" onClick={() => { checked.forEach((id) => void api('item:removeFromProject', id)); setChecked([]) }}>Remove from project</button>}
            {st.scope === 'all' && <button className="btn" onClick={() => { checked.forEach((id) => void api('item:addToProject', id)); setChecked([]) }}>Add to this project</button>}
          </>
        )}
      </div>
      {view === 'web' ? (
        <div className="pane-body">
          <WebView />
        </div>
      ) : view === 'journeys' ? (
        <div className="pane-body">
          <Journeys />
        </div>
      ) : (
        <div className="pane-body" style={{ flexDirection: 'row', outline: dropOver ? '2px dashed var(--accent)' : undefined, outlineOffset: -4 }} onDragOver={(e) => { if (e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes('text/uri-list')) { e.preventDefault(); setDropOver(true) } }} onDragLeave={() => setDropOver(false)} onDrop={onDrop}>
          {!ctx.tiny && (
            <div data-spec-id="P2.2" style={{ width: 132, borderRight: '1px solid var(--line)', padding: '8px 6px', display: 'flex', flexDirection: 'column', gap: 1, fontSize: 12, flexShrink: 0, overflow: 'auto' }}>
              {FILTERS.filter(([n]) => n !== 'Duplicates' || dupIds.size > 0).map(([n, fn]) => (
                <div key={n} className={`list-row${st.filter === n ? ' sel' : ''}`} style={{ fontSize: 12, padding: '5px 8px', color: n === 'Duplicates' ? 'var(--accent)' : undefined }} onClick={() => set({ filter: n })}>
                  <span className="grow">{n}</span>
                  <span className="muted" style={{ fontSize: 10 }}>{pool.filter((r) => fn(r, dupIds)).length}</span>
                </div>
              ))}
            </div>
          )}
          <div className="grow scroll" data-spec-id="P2.3">
            {pairs.length > 0 && (st.filter === 'Duplicates' ? <DupList pairs={pairs} onNotSame={notSame} /> : <DupBanner n={pairs.length} onReview={() => set({ filter: 'Duplicates' })} />)}
            {pool.length === 0 ? (
              <Empty />
            ) : st.filter === 'Duplicates' ? null : (
              <table className="grid cols" style={titleFixed ? { width: fixedSum, minWidth: '100%' } : { minWidth: fixedSum + 160 }}>
                <thead>
                  <tr>
                    <th style={{ width: 34 }} />
                    <th style={{ width: 28 }} />
                    <H c="title" k="title">Title</H>
                    {shown.includes('authors') && <H c="authors">Authors</H>}
                    <H c="year" k="year">Year</H>
                    <H c="opened" k="opened" tip="When you last opened it (on any computer) · newest first">Last opened</H>
                    <H c="type">Type</H>
                    <H c="has" tip="A link (read online) and/or a PDF (offline, highlights)">Has</H>
                    {shown.includes('from') && <H c="from" k="tree">Opened from</H>}
                    {shown.includes('key') && <H c="key">Key</H>}
                    {titleFixed && <th className="col-fill" />}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const d = sort === 'tree' ? depthOf(matching, r) : 0
                    return (
                      <tr key={r.id} className={`clickable${st.sel === r.id ? ' sel' : ''}`} onClick={() => set({ sel: st.sel === r.id ? null : r.id })} onDoubleClick={(e) => openItem(r, { newCopy: e.shiftKey })} onAuxClick={(e) => e.button === 1 && openItem(r, { newCopy: true })} draggable onDragStart={(e) => dragItemRef(e, r)} onContextMenu={onCtx(() => [{ icon: 'copy', label: 'Copy', run: () => void copyItemRef(r) }, { icon: 'pencil', label: 'Rename', hint: 'F2', run: () => renameItem(r.id, document.querySelector(`[data-title-of="${r.id}"]`)) }, { icon: 'bin', label: 'Delete', danger: true, run: () => void deleteItem(r) }], 'P2')} title="Double-click: open · Shift+double-click or middle-click: open in a new copy beside · drag into a note: its card · right-click: copy, rename, delete · F2: rename">
                        <td onClick={(e) => { e.stopPropagation(); setChecked(checked.includes(r.id) ? checked.filter((x) => x !== r.id) : [...checked, r.id]) }}>
                          <input type="checkbox" readOnly checked={checked.includes(r.id)} style={{ accentColor: 'var(--accent)' }} />
                        </td>
                        <td><span className="dot" title={r.status} style={{ background: STATUS_COLOURS[r.status] }} /></td>
                        <td style={{ paddingLeft: 10 + d * 16 }} title={r.title} data-title-of={r.id}>
                          {d > 0 && <span className="muted">└ </span>}
                          {r.title}
                          {dupIds.has(r.id) && <span className="chip" title="Possibly the same work as another item · see Duplicates" style={{ marginLeft: 6, fontSize: 10, color: 'var(--accent)' }}>dup?</span>}
                          {st.scope === 'all' && !members.has(r.id) && <span className="chip" style={{ marginLeft: 6, fontSize: 10 }}>{r.home}</span>}
                        </td>
                        {shown.includes('authors') && <td className="muted">{authorsShort(r)}</td>}
                        <td>{r.year ?? '—'}</td>
                        <Opened at={times.get(r.id)} />
                        <td>{TYPE_LABEL[r.type]}</td>
                        <td><Has it={r} /></td>
                        {shown.includes('from') && <td className="muted">{r.openedFrom ? shortLabel(itemById(r.openedFrom) ?? r).split(' · ')[0] : '—'}</td>}
                        {shown.includes('key') && <td className="mono" style={{ fontSize: 11, color: 'var(--accent)' }}>{r.key ?? ''}</td>}
                        {titleFixed && <td className="col-fill" />}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          </div>
          {sel && ctx.width > 700 && <Drawer it={sel} pairs={pairs} onClose={() => set({ sel: null })} />}
        </div>
      )}
    </>
  )
}

/** P2.3 Last opened: "Today 14:02", "Yesterday", "Mon", "12 Nov"; the full time on hover. */
function Opened({ at }: { at?: string }): ReactNode {
  return at ? <td className="muted" title={`Last opened ${whenLabel(at)}`}>{pastWhen(at)}</td> : <td className="muted" title="Not opened yet">—</td>
}

/** Link and/or PDF chips: what you can read this item as. */
function Has({ it }: { it: Item }): ReactNode {
  return (
    <span className="row-flex" style={{ gap: 4 }}>
      {it.file && <span className="chip" style={{ fontSize: 10, color: 'var(--coral)' }} title={`PDF · ${pretty(it.file)}`}>PDF</span>}
      {it.url && <span className="chip" style={{ fontSize: 10, color: 'var(--blue)' }} title={it.url}>{host(it.url)}</span>}
      {!it.file && !it.url && <span className="muted">—</span>}
    </span>
  )
}

const host = (u: string): string => {
  try {
    return new URL(u).hostname.replace(/^www\./, '')
  } catch {
    return 'link'
  }
}

function DupBanner({ n, onReview }: { n: number; onReview: () => void }): ReactNode {
  return (
    <div data-spec-id="P2.5" className="row-flex" style={{ margin: '8px 10px', padding: '8px 10px', borderRadius: 8, background: 'var(--cite-bg)', border: '1px solid var(--warn-line)', fontSize: 12 }}>
      <span className="grow">{n} possible duplicate{n > 1 ? 's' : ''}: the same work saved twice, e.g. as a link and as a PDF</span>
      <button className="btn sm" onClick={onReview}>Review</button>
    </div>
  )
}

function DupList({ pairs, onNotSame }: { pairs: DupPair[]; onNotSame: (p: DupPair) => void }): ReactNode {
  const side = (it: Item, label: string): ReactNode => (
    <div className="col-flex" style={{ gap: 3, flex: 1, minWidth: 0 }}>
      <span className="label">{label}</span>
      <span style={{ fontSize: 12.5, cursor: 'pointer' }} onDoubleClick={() => openItem(it)} title="Double-click to open">{it.title}</span>
      <span className="muted" style={{ fontSize: 11 }}>{TYPE_LABEL[it.type]} · {it.key ?? '—'} · added {new Date(it.added).toLocaleDateString()}</span>
      <Has it={it} />
    </div>
  )
  return (
    <div data-spec-id="P2.5" className="col-flex" style={{ padding: 10, gap: 10 }}>
      <div className="row-flex">
        <span className="muted grow" style={{ fontSize: 12, lineHeight: 1.5 }}>
          Merging makes one item with both the link and the PDF. Highlights, notes' citations, trails, map links and projects move to it; the other item's record is kept in <span className="mono">items/.merged/</span>.
        </span>
        {pairs.length > 1 && <button className="btn pri" onClick={async () => { for (const p of pairs) await merge(p.keep, p.drop) }}>Merge all {pairs.length}</button>}
      </div>
      {pairs.map((p) => (
        <div key={pairKey(p)} className="col-flex" style={{ gap: 8, padding: 10, borderRadius: 8, border: '1px solid var(--line)', background: 'var(--bg-raised)' }}>
          <div className="row-flex" style={{ alignItems: 'flex-start', gap: 14 }}>
            {side(p.keep, 'Keep')}
            {side(p.drop, 'Merge in')}
          </div>
          <div className="row-flex">
            <span className="muted grow" style={{ fontSize: 11 }}>Why: {p.why}</span>
            <button className="btn sm ghost" title="Keep the other one instead" onClick={() => void merge(p.drop, p.keep)}>Keep the other</button>
            <button className="btn sm ghost" onClick={() => onNotSame(p)}>Not the same</button>
            <button className="btn sm pri" onClick={() => void merge(p.keep, p.drop)}>Merge</button>
          </div>
        </div>
      ))}
    </div>
  )
}

function Empty(): ReactNode {
  return (
    <div style={{ padding: 30, display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 520 }}>
      <strong style={{ fontSize: 16 }}>Your library is empty</strong>
      <span className="muted" style={{ lineHeight: 1.6 }}>
        Paste an arXiv link, DOI or any URL with <span className="k">Ctrl ⇧ Space</span>, drop PDFs here, or import a .bib from Zotero. PDFs are saved to your research folder (papers\) and named by citation key.
      </span>
      <div className="row-flex">
        <button className="btn pri" onClick={() => run('capture.quick')}>Capture…</button>
        <button className="btn" onClick={() => run('library.sample')}>Add three sample papers</button>
      </div>
    </div>
  )
}

function Drawer({ it, pairs, onClose }: { it: Item; pairs: DupPair[]; onClose: () => void }): ReactNode {
  const up = (patch: Partial<Item>): void => void api('item:update', it.id, patch)
  const toast = useStore.getState().toast
  const [busy, setBusy] = useState(false)
  const pair = pairs.find((p) => p.keep.id === it.id || p.drop.id === it.id)
  const twin = pair && (pair.keep.id === it.id ? pair.drop : pair.keep)
  const F = ({ k, children }: { k: string; children: ReactNode }): ReactNode => (
    <>
      <span className="label" style={{ marginTop: 6 }}>{k}</span>
      <div style={{ fontSize: 12 }}>{children}</div>
    </>
  )
  const Edit = ({ v, onSave, mono, area }: { v: string; onSave: (s: string) => void; mono?: boolean; area?: boolean }): ReactNode =>
    area ? (
      <textarea className="fld" rows={3} defaultValue={v} onBlur={(e) => e.target.value !== v && onSave(e.target.value)} style={{ fontSize: 12 }} />
    ) : (
      <input className={`fld${mono ? ' mono' : ''}`} defaultValue={v} onBlur={(e) => e.target.value !== v && onSave(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} style={{ fontSize: 12, padding: '5px 8px' }} />
    )
  const fetchPdf = async (): Promise<void> => {
    setBusy(true)
    try {
      await api('item:fetchPdf', it.id)
      toast('PDF saved to papers/ · readable offline, with highlights', 'ok')
    } catch (e) {
      toast((e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 'info')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div data-spec-id="P2.4" className="scroll" key={it.id} style={{ width: 280, borderLeft: '1px solid var(--line)', padding: 14, display: 'flex', flexDirection: 'column', gap: 4, flexShrink: 0 }}>
      <div className="row-flex" style={{ alignItems: 'flex-start' }}>
        <span className="label grow">{TYPE_LABEL[it.type]}</span>
        <button className="btn icon ghost" onClick={onClose}>×</button>
      </div>
      <Edit v={it.title} onSave={(title) => up({ title })} area />
      {pair && twin && (
        <div data-spec-id="P2.5" style={{ margin: '6px 0', padding: 8, borderRadius: 8, background: 'var(--cite-bg)', border: '1px solid var(--warn-line)', fontSize: 12, lineHeight: 1.45 }}>
          Looks like the same work as <b>{shortLabel(twin)}</b> ({pair.why}).
          <div className="row-flex" style={{ marginTop: 6 }}>
            <button className="btn sm pri" onClick={() => void merge(pair.keep, pair.drop)}>Merge into one</button>
          </div>
        </div>
      )}
      {/* P2.5: what you can read it as */}
      <F k="Read as">
        <div className="col-flex" style={{ gap: 6 }}>
          <div className="row-flex" style={{ gap: 6 }}>
            <span className="tag" style={{ color: 'var(--blue)', width: 34 }}>Link</span>
            {it.url ? (
              <>
                <span className="mono grow" style={{ fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={it.url}>{host(it.url)}</span>
                <button className="btn sm" title="Light reading in the Browser" onClick={() => openUrl(it.url!, { itemId: it.id })}>Open online</button>
              </>
            ) : (
              <span className="muted grow">none</span>
            )}
          </div>
          <div className="row-flex" style={{ gap: 6 }}>
            <span className="tag" style={{ color: 'var(--coral)', width: 34 }}>PDF</span>
            {it.file ? (
              <>
                <span className="mono grow" style={{ fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={pretty(it.file)}>{it.file.split(/[\\/]/).pop()}</span>
                <button className="btn sm" title="Read it here: offline, with highlights" onClick={() => openItem(it)}><IconText icon="book" label="Read" size={13} /></button>
              </>
            ) : (
              <>
                <span className="muted grow">none</span>
                {(it.url || it.arxiv) && <button className="btn sm" disabled={busy} title="Save the PDF to papers/: offline reading and highlights" onClick={fetchPdf}>{busy ? 'Fetching…' : 'Get PDF'}</button>}
                <button className="btn sm ghost" title="Attach a PDF from this computer (copied into papers/)" onClick={() => api('item:locate', it.id)}><IconText icon="clip" label="Attach…" size={13} /></button>
              </>
            )}
          </div>
        </div>
      </F>
      <F k="Authors"><Edit v={it.authors.join('; ')} onSave={(s) => up({ authors: s.split(';').map((a) => a.trim()).filter(Boolean) })} /></F>
      <div className="row-flex">
        <div className="col-flex" style={{ gap: 2, flex: 1 }}><F k="Year"><Edit v={String(it.year ?? '')} onSave={(s) => up({ year: Number(s) || undefined })} /></F></div>
        <div className="col-flex" style={{ gap: 2, flex: 2 }}><F k="Venue"><Edit v={it.venue ?? ''} onSave={(venue) => up({ venue })} /></F></div>
      </div>
      <F k="Status">
        <Seg options={['unread', 'reading', 'read', 'key'] as const} value={it.status} onChange={(status) => up({ status })} />
      </F>
      <F k="Citation key"><Edit v={it.key ?? ''} onSave={(key) => up({ key })} mono /></F>
      <F k="Tags"><Edit v={it.tags.join(', ')} onSave={(s) => up({ tags: s.split(',').map((t) => t.trim()).filter(Boolean) })} /></F>
      {(it.doi || it.arxiv) && <F k="Identifiers"><span className="mono" style={{ fontSize: 11 }}>{[it.doi && `doi:${it.doi}`, it.arxiv && `arXiv:${it.arxiv}`].filter(Boolean).join(' · ')}</span></F>}
      {it.openedFrom && <F k="Opened from">{shortLabel(itemById(it.openedFrom) ?? it)}</F>}
      {it.abstract && <F k="Abstract"><div style={{ color: 'var(--text-2)', lineHeight: 1.5, maxHeight: 160, overflow: 'auto', userSelect: 'text' }}>{it.abstract}</div></F>}
      <div className="row-flex" style={{ marginTop: 10, flexWrap: 'wrap' }}>
        <button className="btn pri" onClick={(e) => openItem(it, { newCopy: e.shiftKey })} title="Shift+click: open in a new copy beside">Open</button>
        {it.file && <button className="btn" onClick={() => api('item:showInFolder', it.id)}>Show in folder</button>}
        {it.key && <button className="btn" onClick={() => { void api('clipboard:write', `\\cite{${it.key}}`); toast(`Copied \\cite{${it.key}}`, 'ok') }}>\cite</button>}
      </div>
    </div>
  )
}
