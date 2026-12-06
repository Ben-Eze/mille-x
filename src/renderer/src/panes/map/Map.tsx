// P1 · Map, the Library's Map view (P2), in two views: Around (P1.7: one paper and what's next to it, in Around.tsx)
// and Everything (P1.2: your topics as regions you can fold, papers inside, lines only where there's a reason:
// reference lists, your follows, notes that cite, links you drew; suggestions = Missing papers cited by several of yours).
// Positions you drag are saved to projects\<slug>\map.json; everything else is laid out automatically.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Item, MapState, Status, Theme } from '@shared/types'
import { isFollow } from '@shared/journeys'
import { missingAll, type Missing } from '@shared/around'
import { usePaneCtx } from '../PaneFrame'
import { useStore } from '@/state/store'
import { api, saveCapture, shortLabel, useData } from '@/state/data'
import { openItem } from '@/state/open'
import { refKey, useRefIndex } from '@/state/cites'
import { Check, Menu, Seg } from '@/components/ui'
import { STATUS_COLOURS, TYPE_LABEL } from '@/components/colours'
import { Icon } from '@/components/icons'
import type { Ref } from '../reader/refs'
import { AroundView, useAroundFocus } from './Around'

const W = 1100
const NODE_H = 28
const THEME_TINTS = ['rgba(127,184,255,.07)', 'rgba(95,211,154,.07)', 'rgba(229,139,107,.07)', 'rgba(181,156,255,.07)', 'rgba(242,165,65,.07)', 'rgba(255,122,198,.06)']

type Suggestion = Missing<Ref>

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
const ghostKey = (r: Ref): string => refKey(r)

/** P1 Map view of the Library: Around (default) or Everything, with their own toolbar. */
export function WebView(): ReactNode {
  const st = useStore((s) => s.panes.library)
  const set = (patch: Partial<typeof st>): void => useStore.getState().setPane('library', patch)
  const data = useData((s) => s.data)
  const ctx = usePaneCtx()
  const [filters, setFilters] = useState({ papers: true, web: true, code: true, notes: true, unread: true, suggestions: true })
  const [noteText, setNoteText] = useState<{ name: string; title: string; text: string }[]>([])
  const idx = useRefIndex()
  const min = useData((s) => s.research.missingMin)
  const lens = st.lens ?? 'around'
  const focus = useAroundFocus(st.focus)

  useEffect(() => {
    if (!window.millex || !data || lens !== 'everything') return
    api<{ name: string; title: string; text: string }[]>('notes:all').then(setNoteText)
  }, [data?.notes.length, lens])

  const suggestions = useMemo(() => (lens === 'everything' ? missingAll(idx, min).slice(0, 8) : []), [idx, min, lens])
  if (!data) return null
  const papers = data.items.filter((i) => i.file || i.type === 'paper' || i.type === 'pdf')

  return (
    <div className="col-flex grow" style={{ gap: 0, minHeight: 0, minWidth: 0 }}>
      <div className="toolbar">
        <Seg spec="P1.2" options={['around', 'everything'] as const} value={lens} onChange={(l) => set({ lens: l })} labels={{ around: 'Around', everything: 'Everything' }} titles={{ around: 'Around one paper · A', everything: 'All your topics · E' }} />
        {lens === 'around' && (
          <Menu
            width={300}
            trigger={(open) => (
              <button className="btn" data-spec-id="P1.7" title="The paper Around is about (follows the one you're reading unless you pick one)" onClick={open} style={{ maxWidth: 260, overflow: 'hidden' }}>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{focus ? shortLabel(focus).split(' · ')[0] : 'Pick a paper'}</span> <span className="muted">▾</span>
              </button>
            )}
          >
            {(close) => (
              <>
                <div className={`menu-item${st.focus === null ? ' sel' : ''}`} onClick={() => { set({ focus: null }); close() }}>The paper you're reading</div>
                <div className="grp">Papers</div>
                <div style={{ maxHeight: 320, overflow: 'auto' }}>
                  {papers.map((it) => <div key={it.id} className={`menu-item${st.focus === it.id ? ' sel' : ''}`} onClick={() => { set({ focus: it.id }); close() }}>{shortLabel(it)}</div>)}
                </div>
              </>
            )}
          </Menu>
        )}
        {lens === 'around' && st.focus && <button className="btn icon" title="Back to the paper you're reading" onClick={() => set({ focus: null })}><Icon name="close" size={13} /></button>}
        {lens === 'everything' && (
          <Menu width={220} trigger={(open) => <button className="btn icon" data-spec-id="P1.3" onClick={open} title="Show"><Icon name="funnel" size={14} /></button>}>
            {() => (
              <div className="col-flex" style={{ padding: 8 }}>
                <span className="label">Show</span>
                <Check on={filters.papers} onChange={(v) => setFilters({ ...filters, papers: v })}>Papers</Check>
                <Check on={filters.web} onChange={(v) => setFilters({ ...filters, web: v })}>Web and video</Check>
                <Check on={filters.code} onChange={(v) => setFilters({ ...filters, code: v })}>Repos and snippets</Check>
                <Check on={filters.notes} onChange={(v) => setFilters({ ...filters, notes: v })}>Notes</Check>
                <Check on={filters.unread} onChange={(v) => setFilters({ ...filters, unread: v })}>Unread items</Check>
                <Check on={filters.suggestions} onChange={(v) => setFilters({ ...filters, suggestions: v })}>Missing (cited by several of yours)</Check>
              </div>
            )}
          </Menu>
        )}
        <span className="grow" />
        {lens === 'everything' && !ctx.tbNarrow && <button className="btn" data-spec-id="P1.4" title="Clear hand-placed positions and lay out again" onClick={() => api('map:save', { ...data.map, positions: {} })}>Auto-arrange</button>}
        {lens === 'everything' && !ctx.tbNarrow && <button className="btn" onClick={() => { const name = prompt('New topic (group) name'); if (name) void api('project:themes', [...data.project.themes, { id: `t${Date.now()}`, name, colour: THEME_TINTS[data.project.themes.length % THEME_TINTS.length] }]) }}>+ Group</button>}
      </div>
      {lens === 'around' ? (
        <AroundView />
      ) : data.items.length === 0 ? (
        <div className="muted" style={{ padding: 30, lineHeight: 1.6, maxWidth: 520 }}>Your papers appear here by topic once you add some (Ctrl+Shift+Space). Lines come from their reference lists and from what you follow.</div>
      ) : (
        <Canvas filters={filters} notes={noteText} suggestions={filters.suggestions ? suggestions : []} />
      )}
    </div>
  )
}

function Canvas({ filters, notes, suggestions }: { filters: Record<string, boolean>; notes: { name: string; title: string; text: string }[]; suggestions: Suggestion[] }): ReactNode {
  const st = useStore((s) => s.panes.library)
  const set = (patch: Partial<typeof st>): void => useStore.getState().setPane('library', patch)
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
  const closed = new Set(st.closed ?? [])
  const idx = useRefIndex()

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
      const folded = closed.has(t.id)
      const h = folded ? 44 : Math.max(120, 56 + Math.ceil(list.length / perRow) * 54)
      const c = colY[0] <= colY[1] ? 0 : 1
      const r = { theme: t, x: 30 + c * (regionW + 30), y: colY[c], w: regionW, h, count: list.length }
      colY[c] += h + 26
      regions.push(r)
      if (folded) return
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
  }, [data, notes, filters, suggestions, themes, st.closed])

  const pos = (n: Node): { x: number; y: number } => drag[n.id] ?? { x: n.x, y: n.y }
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const centre = (n: Node): { x: number; y: number } => ({ x: pos(n).x + Math.min(n.w, 226) / 2, y: pos(n).y + NODE_H / 2 })

  const edges: { a: string; b: string; kind: 'cites' | 'follow' | 'note' | 'link' | 'ghost' }[] = []
  const addEdge = (a: string, b: string, kind: (typeof edges)[number]['kind']): void => {
    if (byId.has(a) && byId.has(b) && !edges.some((x) => x.a === a && x.b === b)) edges.push({ a, b, kind })
  }
  for (const n of nodes) {
    // a paper's reference list: it cites these papers of yours
    for (const r of n.item ? idx.refsOf[n.item.id] ?? [] : []) {
      const m = idx.match(r)
      if (m && m !== n.id) addEdge(n.id, m, 'cites')
    }
    if (n.kind === 'note') {
      const nt = notes.find((x) => `note:${x.name}` === n.id)
      for (const m of nt?.text.matchAll(/@([a-z][\w-]*\d{2,4}[\w-]*)/gi) ?? []) {
        const it = data.allItems.find((i) => i.key === m[1])
        if (it) addEdge(n.id, it.id, 'note')
      }
    }
    if (n.ghost) addEdge(n.ghost.citedIn, n.id, 'ghost')
  }
  // what you followed (follows replace an earlier "cites" line between the same two)
  for (const e of data.trails)
    if (e.from && isFollow(e)) {
      const at = edges.findIndex((x) => (x.a === e.from && x.b === e.item) || (x.a === e.item && x.b === e.from))
      if (at >= 0) edges.splice(at, 1)
      addEdge(e.from, e.item, 'follow')
    }
  for (const [a, b] of map.links) addEdge(a, b, 'link')

  const shown = nodes
  const shownIds = new Set(shown.map((n) => n.id))
  const dim = (_id: string): boolean => false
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
    const it = await saveCapture(id, { openedFrom: s.citedIn, how: 'cited', why: { ref: `[${s.ref.n}]` } })
    useStore.getState().toast(`Added ${shortLabel(it)}`, 'ok')
  }

  return (
    <div ref={ref} style={{ flex: 1, position: 'relative', backgroundColor: 'var(--bg-canvas)', backgroundImage: 'radial-gradient(#232931 1px, transparent 1px)', backgroundSize: '22px 22px', overflow: 'auto' }} onClick={(e) => e.target === e.currentTarget && (set({ detail: null }), setMenu(null))}>
      {linking && <div className="chip" style={{ position: 'sticky', top: 8, left: 8, zIndex: 6, color: 'var(--accent)', display: 'inline-block', margin: 8 }}>Click the node to link to · Esc cancels</div>}
      <div style={{ position: 'relative', width: W * scale, height: height * scale }}>
        <div style={{ position: 'absolute', left: 0, top: 0, width: W, height, transform: `scale(${scale})`, transformOrigin: '0 0' }}>
          {regions.map((r, i) => (
            <div key={r.theme.id} style={{ position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h, borderRadius: 16, border: '1px solid var(--line)', background: r.theme.colour ?? THEME_TINTS[i % THEME_TINTS.length] }}>
              {/* P1.2 · click a topic's name to fold it to one line, or open it again */}
              <span
                className="label"
                title={closed.has(r.theme.id) ? 'Open this topic' : 'Fold this topic'}
                style={{ position: 'absolute', top: 10, left: 14, right: 14, cursor: 'pointer', display: 'flex', gap: 8 }}
                onClick={() => set({ closed: closed.has(r.theme.id) ? [...closed].filter((x) => x !== r.theme.id) : [...closed, r.theme.id] })}
              >
                {r.theme.name}
                <span className="grow" />
                <span className="muted">{r.count} {closed.has(r.theme.id) ? '▸' : '▾'}</span>
              </span>
            </div>
          ))}
          {suggestions.length > 0 && <span className="label" style={{ position: 'absolute', left: 30, top: Math.min(...nodes.filter((n) => n.kind === 'ghost').map((n) => n.y)) - 24 }}>Missing · cited by several of your papers</span>}
          <svg width={W} height={height} style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}>
            {edges.filter((e) => shownIds.has(e.a) && shownIds.has(e.b)).map((e, i) => {
              const A = centre(byId.get(e.a)!)
              const B = centre(byId.get(e.b)!)
              const stroke = e.kind === 'follow' ? '#F2A541' : e.kind === 'note' ? '#7FB8FF' : e.kind === 'link' ? '#B59CFF' : e.kind === 'ghost' ? '#7D8794' : '#3A424D'
              return <line key={i} x1={A.x} y1={A.y} x2={B.x} y2={B.y} stroke={stroke} strokeWidth={e.kind === 'follow' ? 2.5 : 1.5} strokeDasharray={e.kind === 'ghost' ? '5 5' : undefined} opacity={dim(e.a) || dim(e.b) ? 0.2 : 1} />
            })}
          </svg>
          {shown.map((n) => {
            const p = pos(n)
            const style: React.CSSProperties = { position: 'absolute', left: p.x, top: p.y, height: NODE_H, maxWidth: n.ghost ? 520 : 226, fontSize: 12, background: 'var(--bg-raised)', border: '1px solid var(--line)', borderRadius: 8, padding: '0 10px', whiteSpace: 'nowrap', display: 'flex', gap: 6, alignItems: 'center', cursor: linking ? 'crosshair' : 'pointer', opacity: dim(n.id) ? 0.3 : 1, zIndex: 2, overflow: 'hidden' }
            if (n.kind === 'note') Object.assign(style, { background: '#1A2230', borderColor: '#2F4C70' })
            if (n.kind === 'ghost') Object.assign(style, { border: '1px dashed #7D8794', background: 'rgba(14,16,19,.7)', color: 'var(--muted)' })
            if (st.detail === n.id) Object.assign(style, { borderColor: 'var(--accent)', boxShadow: '0 0 0 2px rgba(242,165,65,.3)' })
            return (
              <div
                key={n.id}
                className={pulse === n.id ? 'pulse' : undefined}
                style={style}
                title={n.item ? `${n.item.title}\nclick: details · double-click: open · drag: move · right-click: more` : n.ghost ? `${n.ghost.ref.text}\n${n.ghost.count} of your papers cite it` : n.label}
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
                    <span style={{ fontSize: 10 }}>{n.ghost.count} of yours</span>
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
              <div className="row-flex" style={{ flexWrap: 'wrap' }}>
                <button className="btn pri" onClick={() => openItem(detail.item!)}>Open</button>
                <button className="btn" title="What's around this paper (P1.7)" onClick={() => set({ lens: 'around', focus: detail.item!.id, detail: null })}>Around</button>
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
      <span><span style={{ color: '#3A424D' }}>━</span> cites</span>
      <span><span style={{ color: '#F2A541' }}>━</span> you followed</span>
      <span><span style={{ color: '#7FB8FF' }}>━</span> note cites</span>
      <span><span style={{ color: '#B59CFF' }}>━</span> your links</span>
      <span>┅ missing</span>
    </div>
  )
}

export function depthOf(items: Item[], it: Item): number {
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

export function treeOrder(items: Item[]): Item[] {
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
