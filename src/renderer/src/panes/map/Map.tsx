// P1 · Map: built from your items and their "opened from" links, notes that cite them, trails, named threads and
// manual links. Views (P1.1), zoom levels (P1.2), filters (P1.3), tools (P1.4), suggestions (P1.5).
// Positions you drag are saved to projects\<slug>\map.json; everything else is laid out automatically.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Item, MapState, Status, Theme } from '@shared/types'
import { PaneHeader, usePaneCtx } from '../PaneFrame'
import { useStore } from '@/state/store'
import { api, currentTrail, itemById, saveCapture, shortLabel, useData } from '@/state/data'
import { openItem } from '@/state/open'
import { tooltip } from '@/commands/registry'
import { Check, Menu, Seg } from '@/components/ui'
import { STATUS_COLOURS, TYPE_LABEL } from '@/components/colours'
import { allText, loadPdf } from '../reader/pdf'
import { inLibrary, parseReferences, type Ref } from '../reader/refs'

const W = 1100
const NODE_H = 28
const THEME_TINTS = ['rgba(127,184,255,.07)', 'rgba(95,211,154,.07)', 'rgba(229,139,107,.07)', 'rgba(181,156,255,.07)', 'rgba(242,165,65,.07)', 'rgba(255,122,198,.06)']

interface Suggestion {
  ref: Ref
  count: number
  from: string
}

interface Node {
  id: string
  label: string
  x: number
  y: number
  w: number
  kind: 'item' | 'note' | 'ghost'
  item?: Item
  theme: string
  status?: Status
  ghost?: Suggestion
}

const defaultTheme = (it: Item): string => it.theme ?? (it.type === 'paper' || it.type === 'pdf' ? 'papers' : it.type === 'repo' || it.type === 'snippet' ? 'code' : 'web')
const nodeW = (label: string): number => Math.min(226, label.length * 6.5 + 34)
const ghostKey = (r: Ref): string => r.arxiv ?? r.doi ?? r.title ?? ''

/** P1.5 suggestions: references cited by ≥2 of your items that aren't in the library yet. */
function useSuggestions(items: Item[], files: Record<string, string>): Suggestion[] {
  const [out, setOut] = useState<Suggestion[]>([])
  const key = items.map((i) => i.id).join(',') + Object.keys(files).length
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const counts = new Map<string, Suggestion>()
      for (const it of items.filter((i) => files[i.id]).slice(0, 20)) {
        try {
          const doc = await loadPdf(files[it.id])
          const refs = parseReferences(await allText(files[it.id], doc))
          const seen = new Set<string>()
          for (const r of refs) {
            // Same paper cited in different styles: match on arXiv id, DOI, or the first six words of the title.
            const k = r.arxiv ?? r.doi?.toLowerCase() ?? r.title?.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').slice(0, 6).join(' ')
            if (!k || k.length < 12 || seen.has(k)) continue
            seen.add(k)
            const cur = counts.get(k)
            counts.set(k, cur ? { ...cur, count: cur.count + 1 } : { ref: r, count: 1, from: it.id })
          }
        } catch {
          /* unreadable PDF */
        }
        if (cancelled) return
      }
      const all = useData.getState().data?.allItems ?? []
      setOut([...counts.values()].filter((c) => c.count >= 2 && !inLibrary(c.ref, all)).sort((a, b) => b.count - a.count).slice(0, 8))
    })()
    return () => {
      cancelled = true
    }
  }, [key])
  return out
}

export function MapPane(): ReactNode {
  const st = useStore((s) => s.panes.map)
  const set = (patch: Partial<typeof st>): void => useStore.getState().setPane('map', patch)
  const data = useData((s) => s.data)
  const ctx = usePaneCtx()
  const [filters, setFilters] = useState({ papers: true, web: true, code: true, notes: true, unread: true, suggestions: true })
  const [noteText, setNoteText] = useState<{ name: string; title: string; text: string }[]>([])
  const [files, setFiles] = useState<Record<string, string>>({})

  useEffect(() => {
    if (!window.millex || !data) return
    api<{ name: string; title: string; text: string }[]>('notes:all').then(setNoteText)
    ;(async () => {
      const f: Record<string, string> = {}
      for (const it of data.items.filter((i) => i.file)) {
        const p = await api<string | null>('item:file', it.id)
        if (p) f[it.id] = p
      }
      setFiles(f)
    })()
  }, [data?.items.length, data?.notes.length])

  const suggestions = useSuggestions(data?.items ?? [], files)
  if (!data) return <PaneHeader title="Map" research={false} spec="P1" />

  return (
    <>
      <PaneHeader title="Map" chip={`${data.items.length} items · ${data.notes.length} notes`} research={false} spec="P1" />
      <div className="toolbar">
        <Seg spec="P1.1" options={['web', 'tree', 'list'] as const} value={st.view} onChange={(v) => set({ view: v })} labels={{ web: 'Web', tree: 'Tree', list: 'List' }} />
        {st.view === 'web' && <Seg spec="P1.2" options={['Themes', 'Threads', 'Items'] as const} value={st.zoom === 'Detail' ? 'Items' : st.zoom} onChange={(z) => set({ zoom: z })} />}
        <Menu width={220} trigger={(open) => <button className="btn" data-spec-id="P1.3" onClick={open} title="Filter">{ctx.tbNarrow ? '⏷' : 'Filter ▾'}</button>}>
          {() => (
            <div className="col-flex" style={{ padding: 8 }}>
              <span className="label">Show</span>
              <Check on={filters.papers} onChange={(v) => setFilters({ ...filters, papers: v })}>Papers</Check>
              <Check on={filters.web} onChange={(v) => setFilters({ ...filters, web: v })}>Web and video</Check>
              <Check on={filters.code} onChange={(v) => setFilters({ ...filters, code: v })}>Repos and snippets</Check>
              <Check on={filters.notes} onChange={(v) => setFilters({ ...filters, notes: v })}>Notes</Check>
              <Check on={filters.unread} onChange={(v) => setFilters({ ...filters, unread: v })}>Unread items</Check>
              <Check on={filters.suggestions} onChange={(v) => setFilters({ ...filters, suggestions: v })}>Suggestions</Check>
            </div>
          )}
        </Menu>
        <span className="grow" />
        {!ctx.tbNarrow && <button className="btn" data-spec-id="P1.4" title="Clear hand-placed positions and lay out again" onClick={() => api('map:save', { ...data.map, positions: {} })}>Auto-arrange</button>}
        {!ctx.tbNarrow && <button className="btn" onClick={() => { const name = prompt('New theme (group) name'); if (name) void api('project:themes', [...data.project.themes, { id: `t${Date.now()}`, name, colour: THEME_TINTS[data.project.themes.length % THEME_TINTS.length] }]) }}>+ Group</button>}
        <button className={`btn ${st.focusTrail ? 'pri' : 'on'}`} title={tooltip('map.trail')} onClick={() => set({ focusTrail: !st.focusTrail })}>{ctx.tbNarrow ? 'Trail' : 'Focus trail'}</button>
      </div>
      <div className="pane-body">
        {data.items.length === 0 ? (
          <div className="muted" style={{ padding: 30, lineHeight: 1.6, maxWidth: 520 }}>The map builds itself as you capture and follow links: each item you open from another becomes a connected node. Capture something to start (Ctrl+Shift+Space).</div>
        ) : st.view === 'list' ? (
          <ListView items={data.items} />
        ) : st.view === 'tree' ? (
          <TreeView items={data.items} />
        ) : (
          <Canvas filters={filters} notes={noteText} suggestions={filters.suggestions ? suggestions : []} />
        )}
      </div>
    </>
  )
}

function Canvas({ filters, notes, suggestions }: { filters: Record<string, boolean>; notes: { name: string; title: string; text: string }[]; suggestions: Suggestion[] }): ReactNode {
  const st = useStore((s) => s.panes.map)
  const set = (patch: Partial<typeof st>): void => useStore.getState().setPane('map', patch)
  const data = useData((s) => s.data)!
  const hoverClip = useStore((s) => s.hoverClip)
  const ref = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ w: W, h: 700 })
  const [drag, setDrag] = useState<Record<string, { x: number; y: number }>>({})
  const [linking, setLinking] = useState<string | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; node: Node } | null>(null)
  useEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  useEffect(() => {
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setLinking(null)
        setMenu(null)
      }
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [])

  const map = data.map
  const themes: Theme[] = data.project.themes.length ? data.project.themes : [{ id: 'papers', name: 'Papers', colour: THEME_TINTS[0] }]
  const trail = new Set(currentTrail(data.trails))

  const { nodes, regions, height } = useMemo(() => {
    const keep = (it: Item): boolean => {
      const t = defaultTheme(it)
      if (!it.theme && ((t === 'papers' && !filters.papers) || (t === 'web' && !filters.web) || (t === 'code' && !filters.code))) return false
      return filters.unread || it.status !== 'unread'
    }
    const themeOf = (id: string): string => (themes.some((t) => t.id === id) ? id : themes[0].id)
    const byTheme = new Map<string, Node[]>()
    const add = (n: Node): void => void byTheme.set(n.theme, [...(byTheme.get(n.theme) ?? []), n])
    for (const it of data.items.filter(keep)) {
      const label = shortLabel(it)
      add({ id: it.id, label, x: 0, y: 0, w: nodeW(label), kind: 'item', item: it, theme: themeOf(map.themeOf?.[it.id] ?? defaultTheme(it)), status: it.status })
    }
    if (filters.notes)
      for (const nt of notes) {
        const first = [...nt.text.matchAll(/@([a-z][\w-]*\d{2,4}[\w-]*)/gi)].map((m) => data.allItems.find((i) => i.key === m[1])).find(Boolean)
        const label = nt.title.slice(0, 40)
        add({ id: `note:${nt.name}`, label, x: 0, y: 0, w: nodeW(label) + 20, kind: 'note', theme: themeOf(first ? defaultTheme(first) : themes[0].id) })
      }
    const cols = 2
    const regionW = (W - 30 * (cols + 1)) / cols
    const regions: { theme: Theme; x: number; y: number; w: number; h: number; count: number }[] = []
    const colY = [24, 24]
    const out: Node[] = []
    themes.forEach((t) => {
      const list = byTheme.get(t.id) ?? []
      if (!list.length) return
      const perRow = Math.max(1, Math.floor(regionW / 245))
      const h = Math.max(120, 56 + Math.ceil(list.length / perRow) * 54)
      const c = colY[0] <= colY[1] ? 0 : 1
      const r = { theme: t, x: 30 + c * (regionW + 30), y: colY[c], w: regionW, h, count: list.length }
      colY[c] += h + 26
      regions.push(r)
      list.forEach((n, i) => {
        const saved = map.positions[n.id]
        n.x = saved?.x ?? r.x + 18 + (i % perRow) * (regionW / perRow) + (Math.floor(i / perRow) % 2) * 24
        n.y = saved?.y ?? r.y + 44 + Math.floor(i / perRow) * 54
        out.push(n)
      })
    })
    let height = Math.max(colY[0], colY[1]) + 20
    const ghosts = suggestions.filter((s) => !map.dismissed.includes(ghostKey(s.ref)))
    ghosts.forEach((s, i) => {
      const label = (s.ref.title ?? s.ref.text).slice(0, 48)
      out.push({ id: `ghost:${i}`, label, x: 30 + (i % 2) * 540, y: height + 36 + Math.floor(i / 2) * 46, w: nodeW(label), kind: 'ghost', theme: '', ghost: s })
    })
    if (ghosts.length) height += 56 + Math.ceil(ghosts.length / 2) * 46
    return { nodes: out, regions, height }
  }, [data, notes, filters, suggestions, themes])

  const pos = (n: Node): { x: number; y: number } => drag[n.id] ?? { x: n.x, y: n.y }
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const centre = (n: Node): { x: number; y: number } => ({ x: pos(n).x + Math.min(n.w, 226) / 2, y: pos(n).y + NODE_H / 2 })

  const edges: { a: string; b: string; kind: 'from' | 'trail' | 'note' | 'link' | 'ghost' }[] = []
  const addEdge = (a: string, b: string, kind: (typeof edges)[number]['kind']): void => {
    if (byId.has(a) && byId.has(b) && !edges.some((x) => x.a === a && x.b === b)) edges.push({ a, b, kind })
  }
  for (const n of nodes) {
    if (n.item?.openedFrom) addEdge(n.item.openedFrom, n.id, trail.has(n.id) && trail.has(n.item.openedFrom) ? 'trail' : 'from')
    if (n.kind === 'note') {
      const nt = notes.find((x) => `note:${x.name}` === n.id)
      for (const m of nt?.text.matchAll(/@([a-z][\w-]*\d{2,4}[\w-]*)/gi) ?? []) {
        const it = data.allItems.find((i) => i.key === m[1])
        if (it) addEdge(n.id, it.id, 'note')
      }
    }
    if (n.ghost) addEdge(n.ghost.from, n.id, 'ghost')
  }
  for (const e of data.trails) if (e.from) addEdge(e.from, e.item, trail.has(e.item) && trail.has(e.from) ? 'trail' : 'from')
  for (const [a, b] of map.links) addEdge(a, b, 'link')

  const threadIds = new Set([...trail, ...map.threads.flatMap((t) => t.items)])
  const threads = st.zoom === 'Threads'
  const shown = threads ? nodes.filter((n) => threadIds.has(n.id)) : nodes
  const shownIds = new Set(shown.map((n) => n.id))
  const dim = (id: string): boolean => st.focusTrail && !trail.has(id)
  const scale = Math.max(0.45, Math.min(1.25, box.w / W))
  const detail = st.detail ? byId.get(st.detail) : null
  const pulse = hoverClip?.srcItem

  const saveMap = (m: Partial<MapState>): void => void api('map:save', { ...map, ...m })

  const onNodeDown = (e: React.PointerEvent, n: Node): void => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return
    const sx = e.clientX
    const sy = e.clientY
    const o = pos(n)
    let moved = false
    const at = (ev: PointerEvent): { x: number; y: number } => ({ x: o.x + (ev.clientX - sx) / scale, y: o.y + (ev.clientY - sy) / scale })
    const move = (ev: PointerEvent): void => {
      if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) > 3) moved = true
      if (moved && n.kind !== 'ghost') setDrag((d) => ({ ...d, [n.id]: at(ev) }))
    }
    const up = (ev: PointerEvent): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      if (moved && n.kind !== 'ghost') return saveMap({ positions: { ...map.positions, [n.id]: at(ev) } })
      if (linking && linking !== n.id && n.kind !== 'ghost') {
        saveMap({ links: [...map.links, [linking, n.id, 'related']] })
        setLinking(null)
        useStore.getState().toast('Linked', 'ok')
        return
      }
      if (n.kind !== 'ghost') set({ detail: n.id })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const acceptGhost = async (s: Suggestion): Promise<void> => {
    const id = s.ref.arxiv ? `arXiv:${s.ref.arxiv}` : s.ref.doi ? `doi:${s.ref.doi}` : null
    if (!id) return useStore.getState().toast('That reference has no arXiv id or DOI · open it from the Reader to search for it', 'info')
    const it = await saveCapture(id, { openedFrom: s.from, how: 'cited' })
    useStore.getState().toast(`Added ${shortLabel(it)}`, 'ok')
  }

  if (st.zoom === 'Themes') {
    return (
      <div ref={ref} style={{ flex: 1, position: 'relative', background: 'var(--bg-canvas)', overflow: 'auto' }}>
        <div style={{ position: 'relative', width: W * scale, height: height * scale }}>
          <div style={{ position: 'absolute', left: 0, top: 0, width: W, height, transform: `scale(${scale})`, transformOrigin: '0 0' }}>
            {regions.map((r, i) => (
              <div key={r.theme.id} onClick={() => set({ zoom: 'Items' })} style={{ position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h, borderRadius: 18, border: '1px solid var(--line)', background: r.theme.colour ?? THEME_TINTS[i % THEME_TINTS.length], display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, cursor: 'zoom-in' }}>
                <span style={{ fontSize: 20, fontWeight: 600 }}>{r.theme.name}</span>
                <span className="muted" style={{ fontSize: 13 }}>{r.count} items</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div ref={ref} style={{ flex: 1, position: 'relative', backgroundColor: 'var(--bg-canvas)', backgroundImage: 'radial-gradient(#232931 1px, transparent 1px)', backgroundSize: '22px 22px', overflow: 'auto' }} onClick={(e) => e.target === e.currentTarget && (set({ detail: null }), setMenu(null))}>
      {linking && <div className="chip" style={{ position: 'sticky', top: 8, left: 8, zIndex: 6, color: 'var(--accent)', display: 'inline-block', margin: 8 }}>Click the node to link to · Esc cancels</div>}
      <div style={{ position: 'relative', width: W * scale, height: height * scale }}>
        <div style={{ position: 'absolute', left: 0, top: 0, width: W, height, transform: `scale(${scale})`, transformOrigin: '0 0' }}>
          {!threads && regions.map((r, i) => (
            <div key={r.theme.id} style={{ position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h, borderRadius: 16, border: '1px solid var(--line)', background: r.theme.colour ?? THEME_TINTS[i % THEME_TINTS.length] }}>
              <span className="label" style={{ position: 'absolute', top: 10, left: 14 }}>{r.theme.name}</span>
            </div>
          ))}
          {threads && (
            <div style={{ position: 'absolute', left: 30, top: 4, display: 'flex', gap: 12 }}>
              <span className="label">Threads:</span>
              {map.threads.map((t) => <span key={t.id} className="muted" style={{ fontSize: 12 }}>{t.name} · {t.items.length}</span>)}
              {!map.threads.length && <span className="muted" style={{ fontSize: 12 }}>showing the current trail · name it in the trail panel</span>}
            </div>
          )}
          {!threads && suggestions.length > 0 && <span className="label" style={{ position: 'absolute', left: 30, top: Math.min(...nodes.filter((n) => n.kind === 'ghost').map((n) => n.y)) - 24 }}>Suggested · cited by several of your items</span>}
          <svg width={W} height={height} style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}>
            {edges.filter((e) => shownIds.has(e.a) && shownIds.has(e.b)).map((e, i) => {
              const A = centre(byId.get(e.a)!)
              const B = centre(byId.get(e.b)!)
              const stroke = e.kind === 'trail' ? '#F2A541' : e.kind === 'note' ? '#7FB8FF' : e.kind === 'link' ? '#B59CFF' : e.kind === 'ghost' ? '#7D8794' : '#3A424D'
              return <line key={i} x1={A.x} y1={A.y} x2={B.x} y2={B.y} stroke={stroke} strokeWidth={e.kind === 'trail' ? 2.5 : 1.5} strokeDasharray={e.kind === 'ghost' ? '5 5' : undefined} opacity={dim(e.a) || dim(e.b) ? 0.2 : 1} />
            })}
          </svg>
          {shown.map((n) => {
            const p = pos(n)
            const style: React.CSSProperties = { position: 'absolute', left: p.x, top: p.y, height: NODE_H, maxWidth: n.ghost ? 520 : 226, fontSize: 12, background: 'var(--bg-raised)', border: '1px solid var(--line)', borderRadius: 8, padding: '0 10px', whiteSpace: 'nowrap', display: 'flex', gap: 6, alignItems: 'center', cursor: linking ? 'crosshair' : 'pointer', opacity: dim(n.id) ? 0.3 : 1, zIndex: 2, overflow: 'hidden' }
            if (trail.has(n.id)) style.borderColor = '#F2A541'
            if (n.kind === 'note') Object.assign(style, { background: '#1A2230', borderColor: '#2F4C70' })
            if (n.kind === 'ghost') Object.assign(style, { border: '1px dashed #7D8794', background: 'rgba(14,16,19,.7)', color: 'var(--muted)' })
            if (st.detail === n.id) Object.assign(style, { borderColor: 'var(--accent)', boxShadow: '0 0 0 2px rgba(242,165,65,.3)' })
            return (
              <div
                key={n.id}
                className={pulse === n.id ? 'pulse' : undefined}
                style={style}
                title={n.item ? `${n.item.title}\nclick: details · double-click: open · drag: move · right-click: more` : n.ghost ? n.ghost.ref.text : n.label}
                onPointerDown={(e) => onNodeDown(e, n)}
                onDoubleClick={() => {
                  if (n.item) openItem(n.item)
                  else if (n.kind === 'note') {
                    useStore.getState().setPane('notes', { note: n.id.slice(5), preview: true })
                    useStore.getState().openPane('notes', 'beside')
                  }
                }}
                onContextMenu={(e) => {
                  e.preventDefault()
                  if (n.kind !== 'ghost') setMenu({ x: e.clientX, y: e.clientY, node: n })
                }}
              >
                {n.kind === 'note' ? <span style={{ fontSize: 10, color: '#7FB8FF', fontWeight: 600 }}>NOTE</span> : n.item?.type === 'video' ? <span style={{ fontSize: 10, color: '#FF5C5C', fontWeight: 700 }}>▶</span> : n.kind === 'ghost' ? null : <span className="dot" style={{ background: STATUS_COLOURS[n.status ?? 'unread'] }} />}
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{n.label}</span>
                {n.ghost && (
                  <>
                    <span style={{ fontSize: 10 }}>cited by {n.ghost.count}</span>
                    <button className="btn sm" title="Accept: fetch and add" onClick={() => acceptGhost(n.ghost!)}>✓</button>
                    <button className="btn sm" title="Dismiss" onClick={() => saveMap({ dismissed: [...map.dismissed, ghostKey(n.ghost!.ref)] })}>×</button>
                  </>
                )}
              </div>
            )
          })}
          {detail?.item && (
            <div className="overlay fadein" style={{ position: 'absolute', left: Math.min(pos(detail).x, W - 380), top: pos(detail).y + 36, width: 360, padding: 14, display: 'flex', flexDirection: 'column', gap: 8, zIndex: 5, borderColor: 'var(--accent)' }} onPointerDown={(e) => e.stopPropagation()}>
              <div className="row-flex" style={{ alignItems: 'flex-start' }}>
                <strong style={{ fontSize: 14, lineHeight: 1.35, flex: 1 }}>{detail.item.title}</strong>
                <button className="btn icon ghost" onClick={() => set({ detail: null })}>×</button>
              </div>
              <span className="muted" style={{ fontSize: 12 }}>{TYPE_LABEL[detail.item.type]} · {detail.item.authors.slice(0, 3).join(', ')}{detail.item.authors.length > 3 ? ' et al.' : ''} · {detail.item.year ?? ''}</span>
              {detail.item.abstract && <span style={{ fontSize: 12, color: 'var(--text-2)', lineHeight: 1.5, maxHeight: 110, overflow: 'auto' }}>{detail.item.abstract}</span>}
              {detail.item.openedFrom && <span className="muted" style={{ fontSize: 11 }}>Opened from {shortLabel(itemById(detail.item.openedFrom) ?? detail.item)}</span>}
              <div className="row-flex" style={{ flexWrap: 'wrap' }}>
                <button className="btn pri" onClick={() => openItem(detail.item!)}>Open</button>
                <Seg options={['unread', 'reading', 'read', 'key'] as const} value={detail.item.status} onChange={(v) => api('item:update', detail.item!.id, { status: v })} labels={{ unread: 'Unread', reading: 'Reading', read: 'Read', key: 'Key' }} />
              </div>
            </div>
          )}
        </div>
      </div>
      <Legend />
      {menu && (
        <div className="popover fadein" style={{ left: menu.x, top: menu.y, width: 220 }} onMouseLeave={() => setMenu(null)}>
          {menu.node.item && <div className="menu-item" onClick={() => { openItem(menu.node.item!); setMenu(null) }}>Open</div>}
          <div className="menu-item" onClick={() => { setLinking(menu.node.id); setMenu(null) }}>Link to…</div>
          {menu.node.item && (
            <>
              <div className="grp">Move to theme</div>
              {themes.map((t) => <div key={t.id} className="menu-item" onClick={() => { saveMap({ themeOf: { ...(map.themeOf ?? {}), [menu.node.id]: t.id } }); setMenu(null) }}>{t.name}</div>)}
              <div className="grp">Status</div>
              <div className="row-flex" style={{ padding: '4px 10px' }}>{(['unread', 'reading', 'read', 'key'] as const).map((s) => <span key={s} title={s} className="dot" style={{ width: 14, height: 14, background: STATUS_COLOURS[s], cursor: 'pointer' }} onClick={() => { void api('item:update', menu.node.item!.id, { status: s }); setMenu(null) }} />)}</div>
              <div className="menu-item" style={{ color: '#FF8A8A' }} onClick={() => { void api('item:removeFromProject', menu.node.item!.id); setMenu(null) }}>Remove from this project</div>
            </>
          )}
          {map.links.some(([a, b]) => a === menu.node.id || b === menu.node.id) && <div className="menu-item" onClick={() => { saveMap({ links: map.links.filter(([a, b]) => a !== menu.node.id && b !== menu.node.id) }); setMenu(null) }}>Remove manual links</div>}
        </div>
      )}
    </div>
  )
}

function Legend(): ReactNode {
  return (
    <div className="row-flex muted" style={{ position: 'sticky', left: 14, bottom: 10, gap: 12, fontSize: 11, flexWrap: 'wrap', padding: '0 14px 10px', pointerEvents: 'none' }}>
      {(['unread', 'reading', 'read', 'key'] as const).map((s) => (
        <span key={s} className="row-flex" style={{ gap: 4 }}><span className="dot" style={{ background: STATUS_COLOURS[s] }} />{s}</span>
      ))}
      <span><span style={{ color: '#F2A541' }}>━</span> trail</span>
      <span><span style={{ color: '#7FB8FF' }}>━</span> note cites</span>
      <span><span style={{ color: '#B59CFF' }}>━</span> your links</span>
      <span>┅ suggested</span>
    </div>
  )
}

function depthOf(items: Item[], it: Item): number {
  let d = 0
  let cur: Item | undefined = it
  const ids = new Set(items.map((i) => i.id))
  while (cur?.openedFrom && ids.has(cur.openedFrom) && d < 12) {
    const parent: string = cur.openedFrom
    cur = items.find((i) => i.id === parent)
    d++
  }
  return d
}

function treeOrder(items: Item[]): Item[] {
  const ids = new Set(items.map((i) => i.id))
  const out: Item[] = []
  const walk = (parent: string | undefined): void => {
    for (const it of items.filter((i) => (parent ? i.openedFrom === parent : !i.openedFrom || !ids.has(i.openedFrom))).sort((a, b) => a.added.localeCompare(b.added))) {
      if (out.includes(it)) continue
      out.push(it)
      walk(it.id)
    }
  }
  walk(undefined)
  return out
}

function TreeView({ items }: { items: Item[] }): ReactNode {
  const trail = new Set(currentTrail(useData.getState().data?.trails ?? []))
  return (
    <div className="scroll" style={{ flex: 1, padding: 20, background: 'var(--bg-canvas)' }}>
      <span className="label">Tree · laid out by “opened from”</span>
      <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
        {treeOrder(items).map((it) => {
          const d = depthOf(items, it)
          return (
            <div key={it.id} style={{ display: 'flex', alignItems: 'center', gap: 8, marginLeft: d * 30 }}>
              {d > 0 && <span style={{ color: 'var(--line-strong)', fontFamily: 'var(--mono)' }}>└─</span>}
              <span onDoubleClick={() => openItem(it)} title="Double-click to open" style={{ display: 'flex', gap: 6, alignItems: 'center', background: 'var(--bg-raised)', border: `1px solid ${trail.has(it.id) ? '#F2A541' : 'var(--line)'}`, borderRadius: 8, padding: '5px 10px', fontSize: 12, cursor: 'pointer' }}>
                <span className="dot" style={{ background: STATUS_COLOURS[it.status] }} />
                {shortLabel(it)}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function ListView({ items }: { items: Item[] }): ReactNode {
  const [sort, setSort] = useState<'tree' | 'year' | 'status' | 'added'>('tree')
  const rows = sort === 'tree' ? treeOrder(items) : [...items].sort((a, b) => (sort === 'year' ? (b.year ?? 0) - (a.year ?? 0) : sort === 'status' ? a.status.localeCompare(b.status) : b.added.localeCompare(a.added)))
  const H = ({ k, children }: { k: typeof sort; children: ReactNode }): ReactNode => <th style={{ cursor: 'pointer' }} onClick={() => setSort(k)}>{children}{sort === k ? ' ▾' : ''}</th>
  return (
    <div className="scroll" style={{ flex: 1 }}>
      <table className="grid">
        <thead>
          <tr><H k="tree">Item</H><th>Type</th><H k="status">Status</H><H k="year">Year</H><H k="added">Added</H></tr>
        </thead>
        <tbody>
          {rows.map((it) => {
            const d = sort === 'tree' ? depthOf(items, it) : 0
            return (
              <tr key={it.id} className="clickable" onDoubleClick={() => openItem(it)}>
                <td style={{ paddingLeft: 10 + d * 18 }}>{d > 0 ? '└ ' : ''}{shortLabel(it)}</td>
                <td>{TYPE_LABEL[it.type]}</td>
                <td style={{ color: STATUS_COLOURS[it.status] }}>{it.status}</td>
                <td>{it.year ?? '—'}</td>
                <td className="muted">{new Date(it.added).toLocaleDateString()}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
