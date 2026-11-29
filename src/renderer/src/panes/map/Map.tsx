// P1 · Map: views (P1.1), zoom levels (P1.2), filter (P1.3), tools (P1.4), suggestions (P1.5), minimap (P1.6).
// Phase 6 builds this from real trails and links with auto layout; for now nodes are mock and draggable.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { PaneHeader, usePaneCtx } from '../PaneFrame'
import { useStore } from '@/state/store'
import { Menu, Seg, STATUS_COLOUR, Check } from '@/components/ui'
import { MAP_EDGES, MAP_NODES, MAP_REGIONS, SUGGESTION_REASON, TRAIL, type MapNode } from '@/mock/world'
import { tooltip } from '@/commands/registry'

const W = 1100
const H = 680

export function MapPane(): ReactNode {
  const st = useStore((s) => s.panes.map)
  const set = (patch: Partial<typeof st>): void => useStore.getState().setPane('map', patch)
  const ctx = usePaneCtx()
  const [filters, setFilters] = useState({ papers: true, web: true, video: true, notes: true, unread: true })

  return (
    <>
      <PaneHeader title="Map" chip="Thread · ML weather, sparse obs" research={false} spec="P1" />
      <div className="toolbar">
        <Seg spec="P1.1" options={['web', 'tree', 'list'] as const} value={st.view} onChange={(v) => set({ view: v })} labels={{ web: 'Web', tree: 'Tree', list: 'List' }} />
        {st.view === 'web' && <Seg spec="P1.2" options={['Themes', 'Threads', 'Items', 'Detail'] as const} value={st.zoom} onChange={(z) => set({ zoom: z, detail: z === 'Detail' ? st.detail ?? 'aa' : st.detail })} />}
        <Menu
          width={220}
          trigger={(open) => (
            <button className="btn" data-spec-id="P1.3" onClick={open} title="Filter">
              {ctx.tbNarrow ? '⏷' : 'Filter ▾'}
            </button>
          )}
        >
          {() => (
            <div className="col-flex" style={{ padding: 8 }}>
              <span className="label">Type</span>
              <Check on={filters.papers} onChange={(v) => setFilters({ ...filters, papers: v })}>Papers</Check>
              <Check on={filters.web} onChange={(v) => setFilters({ ...filters, web: v })}>Web pages</Check>
              <Check on={filters.video} onChange={(v) => setFilters({ ...filters, video: v })}>Videos</Check>
              <Check on={filters.notes} onChange={(v) => setFilters({ ...filters, notes: v })}>Notes</Check>
              <span className="label">Status</span>
              <Check on={filters.unread} onChange={(v) => setFilters({ ...filters, unread: v })}>Show unread</Check>
            </div>
          )}
        </Menu>
        <span className="grow" />
        {!ctx.tbNarrow && <button className="btn" data-spec-id="P1.4" onClick={() => useStore.getState().toast('Auto-arranged · positions you moved by hand are kept', 'ok')}>Auto-arrange</button>}
        {!ctx.tbNarrow && <button className="btn">+ Group</button>}
        {!ctx.tbNarrow && <button className="btn">+ Link</button>}
        <button className={`btn ${st.focusTrail ? 'pri' : 'on'}`} title={tooltip('map.trail')} onClick={() => set({ focusTrail: !st.focusTrail })}>
          {ctx.tbNarrow ? 'Trail' : 'Focus trail'}
        </button>
      </div>
      <div className="pane-body">
        {st.view === 'list' ? <ListView /> : st.view === 'tree' ? <TreeView /> : <WebView filters={filters} />}
      </div>
    </>
  )
}

function useFit(): [React.RefObject<HTMLDivElement | null>, number, { w: number; h: number }] {
  const ref = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ w: W, h: H })
  useEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return [ref, Math.min(box.w / W, (box.h - 30) / H, 1.25), box]
}

function WebView({ filters }: { filters: Record<string, boolean> }): ReactNode {
  const st = useStore((s) => s.panes.map)
  const hoverClip = useStore((s) => s.hoverClip)
  const set = (patch: Partial<typeof st>): void => useStore.getState().setPane('map', patch)
  const ctx = usePaneCtx()
  const [ref, scale, box] = useFit()
  const [pos, setPos] = useState<Record<string, { x: number; y: number }>>({})
  const reserveW = ctx.reserve && ctx.reserve.corner !== 'strip' ? ctx.reserve.w : 0

  const nodes = MAP_NODES.filter((n) => {
    if (n.ghost && (st.dismissed.includes(n.id) || st.accepted.includes(n.id))) return st.accepted.includes(n.id)
    if (n.type === 'Paper' || n.type === 'Local PDF') return filters.papers && (filters.unread || n.status !== 'unread')
    if (n.type === 'Web') return filters.web
    if (n.type === 'Video') return filters.video
    if (n.type === 'Note') return filters.notes
    return true
  })
    .map((n) => ({ ...n, ...pos[n.id], ghost: n.ghost && !st.accepted.includes(n.id) }))
    .filter((n) => !st.region || n.theme === st.region)
  const byId = Object.fromEntries(nodes.map((n) => [n.id, n]))
  const center = (n: MapNode): { x: number; y: number } => ({ x: n.x + (n.label.length * 6.4 + 34) / 2, y: n.y + 14 })
  const trailIds = new Set(['gc', 'wb', 'aa'])
  const dim = (id: string): boolean => st.focusTrail && !trailIds.has(id)
  const pulseNode = hoverClip?.srcItem

  if (st.zoom === 'Themes') {
    return (
      <div ref={ref} style={{ flex: 1, position: 'relative', background: 'var(--bg-canvas)', overflow: 'hidden' }}>
        <div style={{ position: 'absolute', left: 0, top: 0, width: W, height: H, transform: `scale(${scale})`, transformOrigin: '0 0' }}>
          {MAP_REGIONS.map((r, i) => (
            <div
              key={r.id}
              className="region-card"
              onClick={() => set({ zoom: 'Items', region: r.id })}
              style={{ position: 'absolute', left: 40 + (i % 2) * 540, top: 40 + Math.floor(i / 2) * 320, width: 500, height: 280, borderRadius: 18, border: '1px solid var(--line)', background: r.tint, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, cursor: 'zoom-in' }}
              title="Click to zoom into this theme"
            >
              <span style={{ fontSize: 20, fontWeight: 600 }}>{r.label}</span>
              <span className="muted" style={{ fontSize: 13 }}>{r.sub}</span>
            </div>
          ))}
        </div>
        <Legend />
      </div>
    )
  }

  const threads = st.zoom === 'Threads'
  const shown = threads ? nodes.filter((n) => trailIds.has(n.id) || n.note) : nodes
  const shownIds = new Set(shown.map((n) => n.id))
  const detailNode = st.zoom === 'Detail' || st.detail ? byId[st.detail ?? 'aa'] : null

  return (
    <div ref={ref} style={{ flex: 1, position: 'relative', backgroundColor: 'var(--bg-canvas)', backgroundImage: 'radial-gradient(#232931 1px, transparent 1px)', backgroundSize: '22px 22px', overflow: 'hidden' }}>
      <div style={{ position: 'absolute', left: 0, top: 0, width: W, height: H, transform: `scale(${scale})`, transformOrigin: '0 0' }}>
        {!threads &&
          MAP_REGIONS.filter((r) => !st.region || r.id === st.region).map((r) => (
            <div key={r.id} style={{ position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h, borderRadius: 18, border: '1px solid var(--line)', background: r.c }}>
              <span className="label" style={{ position: 'absolute', top: 10, left: 14 }}>{r.label}</span>
            </div>
          ))}
        {threads && (
          <div style={{ position: 'absolute', left: 30, top: 20, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span className="label">Thread · ML weather, sparse obs</span>
            <span className="muted" style={{ fontSize: 12 }}>{TRAIL.map((t) => t.label).join(' → ')} → toy test</span>
          </div>
        )}
        <svg width={W} height={H} style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}>
          {MAP_EDGES.filter(([a, b]) => shownIds.has(a) && shownIds.has(b)).map(([a, b, k]) => {
            const A = center(byId[a])
            const B = center(byId[b])
            const ghost = k === 'ghost' && (byId[b].ghost || byId[a].ghost)
            const stroke = k === 'trail' ? '#F2A541' : k === 'note' ? '#7FB8FF' : ghost ? '#7D8794' : '#3A424D'
            return <line key={a + b} x1={A.x} y1={A.y} x2={B.x} y2={B.y} stroke={stroke} strokeWidth={k === 'trail' ? 2.5 : 1.5} strokeDasharray={ghost ? '5 5' : undefined} opacity={dim(a) || dim(b) ? 0.2 : 1} />
          })}
        </svg>
        {shown.map((n) => (
          <Node key={n.id} n={n} dim={dim(n.id)} pulse={pulseNode === n.id} scale={scale} onMove={(x, y) => setPos({ ...pos, [n.id]: { x, y } })} />
        ))}
        {detailNode && (
          <div className="overlay fadein" style={{ position: 'absolute', left: Math.min(detailNode.x, W - 380), top: Math.min(detailNode.y + 40, H - 240), width: 340, padding: 16, display: 'flex', flexDirection: 'column', gap: 9, zIndex: 5, borderColor: 'var(--accent)' }}>
            <div className="row-flex">
              <strong style={{ fontSize: 15, lineHeight: 1.35, flex: 1 }}>{detailNode.label}</strong>
              <button className="btn icon ghost" onClick={() => set({ detail: null, zoom: st.zoom === 'Detail' ? 'Items' : st.zoom })}>×</button>
            </div>
            <span className="muted" style={{ fontSize: 12 }}>{detailNode.type} · {detailNode.year ?? ''} · status {detailNode.status ?? 'note'}</span>
            <span style={{ fontSize: 12, color: 'var(--text-2)', lineHeight: 1.5 }}>Summary, your highlights and notes appear here. Opened from WeatherBench 2 (reference [45]).</span>
            <div className="row-flex">
              <button className="btn pri" onClick={() => useStore.getState().openPane(detailNode.type === 'Web' || detailNode.type === 'Video' ? 'browser' : detailNode.type === 'Note' ? 'notes' : 'reader')}>Open</button>
              <button className="btn">Notes</button>
              <button className="btn" onClick={() => useStore.getState().toast('Sent to iPad', 'ok')}>Send to iPad</button>
            </div>
          </div>
        )}
      </div>
      {st.region && (
        <button className="btn" style={{ position: 'absolute', top: 10, left: 12 + (ctx.reserve?.corner === 'tl' ? reserveW : 0) }} onClick={() => set({ region: null, zoom: 'Themes' })}>
          ← All themes
        </button>
      )}
      <Legend />
      <Minimap box={box} scale={scale} />
    </div>
  )
}

function Node({ n, dim, pulse, scale, onMove }: { n: MapNode & { ghost?: boolean }; dim: boolean; pulse: boolean; scale: number; onMove: (x: number, y: number) => void }): ReactNode {
  const st = useStore.getState
  const set = (patch: Partial<ReturnType<typeof st>['panes']['map']>): void => st().setPane('map', patch)
  const style: React.CSSProperties = {
    position: 'absolute', left: n.x, top: n.y, fontSize: 12, background: 'var(--bg-raised)', border: '1px solid var(--line)', borderRadius: 8, padding: '6px 10px',
    whiteSpace: 'nowrap', display: 'flex', gap: 6, alignItems: 'center', cursor: 'pointer', opacity: dim ? 0.3 : 1, zIndex: 2
  }
  if (n.trail) style.borderColor = '#F2A541'
  if (n.ghost) Object.assign(style, { border: '1px dashed #7D8794', background: 'rgba(14,16,19,.6)', color: 'var(--muted)' })
  if (n.note) Object.assign(style, { background: '#1A2230', borderColor: '#2F4C70' })
  return (
    <div
      className={pulse ? 'pulse' : undefined}
      style={style}
      title={n.ghost ? `Suggested: ${SUGGESTION_REASON[n.id]}` : 'Click: open · double-click: detail · drag: move'}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('button')) return
        const sx = e.clientX
        const sy = e.clientY
        const ox = n.x
        const oy = n.y
        let moved = false
        const move = (ev: PointerEvent): void => {
          if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) > 3) moved = true
          if (moved) onMove(ox + (ev.clientX - sx) / scale, oy + (ev.clientY - sy) / scale)
        }
        const up = (): void => {
          window.removeEventListener('pointermove', move)
          window.removeEventListener('pointerup', up)
          if (!moved && !n.ghost) set({ detail: n.id })
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', up)
      }}
      onDoubleClick={() => set({ detail: n.id, zoom: 'Detail' })}
    >
      {n.note ? <span style={{ fontSize: 10, color: '#7FB8FF', fontWeight: 600 }}>NOTE</span> : n.video ? <span style={{ fontSize: 10, color: '#FF5C5C', fontWeight: 700 }}>▶</span> : <span className="dot" style={{ background: STATUS_COLOUR[n.status ?? 'unread'] }} />}
      {n.label}
      {n.ghost && (
        <>
          <span className="muted" style={{ fontSize: 10 }}>{SUGGESTION_REASON[n.id]}</span>
          <button className="btn sm" title="Accept (A)" onClick={() => set({ accepted: [...st().panes.map.accepted, n.id] })}>✓</button>
          <button className="btn sm" title="Dismiss (X)" onClick={() => set({ dismissed: [...st().panes.map.dismissed, n.id] })}>×</button>
        </>
      )}
    </div>
  )
}

function Legend(): ReactNode {
  return (
    <div className="row-flex muted" style={{ position: 'absolute', left: 14, bottom: 10, gap: 12, fontSize: 11, flexWrap: 'wrap' }}>
      {(['unread', 'reading', 'read', 'key'] as const).map((s) => (
        <span key={s} className="row-flex" style={{ gap: 4 }}>
          <span className="dot" style={{ background: STATUS_COLOUR[s] }} />
          {s}
        </span>
      ))}
      <span>
        <span style={{ color: '#F2A541' }}>━</span> trail
      </span>
      <span>┅ suggested</span>
    </div>
  )
}

function Minimap({ box, scale }: { box: { w: number; h: number }; scale: number }): ReactNode {
  if (box.w < 520) return null
  const mw = 150
  const k = mw / W
  return (
    <div data-spec-id="P1.6" style={{ position: 'absolute', right: 12, bottom: 12, width: mw, height: H * k, background: 'rgba(11,13,16,.85)', border: '1px solid var(--line)', borderRadius: 6, overflow: 'hidden' }}>
      {MAP_REGIONS.map((r) => (
        <div key={r.id} style={{ position: 'absolute', left: r.x * k, top: r.y * k, width: r.w * k, height: r.h * k, background: r.tint, borderRadius: 3 }} />
      ))}
      {MAP_NODES.map((n) => (
        <div key={n.id} style={{ position: 'absolute', left: n.x * k, top: n.y * k, width: 14, height: 3, borderRadius: 1, background: n.trail ? '#F2A541' : '#5A636E' }} />
      ))}
      <div style={{ position: 'absolute', left: 0, top: 0, width: Math.min(mw, (box.w / scale) * k), height: Math.min(H * k, (box.h / scale) * k), border: '1px solid var(--accent)', borderRadius: 3 }} />
    </div>
  )
}

const TREE: [string, number, string][] = [
  ['Lam 2023 · GraphCast', 0, 'key'],
  ['DeepMind blog · GraphCast', 1, 'read'],
  ['CMCC lecture · Remi Lam', 1, 'read'],
  ['Bi 2023 · Pangu-Weather', 1, 'unread'],
  ['google-deepmind/graphcast', 1, 'unread'],
  ['Rasp 2024 · WeatherBench 2', 1, 'read'],
  ['Hersbach 2020 · ERA5', 2, 'reading'],
  ['Allen 2025 · Aardvark Weather', 2, 'key'],
  ['Claude chat · toy test', 3, 'read'],
  ['Lu 2017 · Reservoir observers', 4, 'key'],
  ['Lorenz 1996 · L96 model', 4, 'read'],
  ['Note · Toy test: L96, half sensors', 4, 'read']
]

function TreeView(): ReactNode {
  return (
    <div className="scroll" style={{ flex: 1, padding: 20, background: 'var(--bg-canvas)' }}>
      <span className="label">Tree · laid out by “opened from”</span>
      <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
        {TREE.map(([t, d, s]) => (
          <div key={t} style={{ display: 'flex', alignItems: 'center', gap: 8, marginLeft: d * 34 }}>
            {d > 0 && <span style={{ color: 'var(--line-strong)', fontFamily: 'var(--mono)' }}>└─</span>}
            <span style={{ display: 'flex', gap: 6, alignItems: 'center', background: 'var(--bg-raised)', border: `1px solid ${['Lam 2023 · GraphCast', 'Rasp 2024 · WeatherBench 2', 'Allen 2025 · Aardvark Weather'].includes(t) ? '#F2A541' : 'var(--line)'}`, borderRadius: 8, padding: '5px 10px', fontSize: 12 }}>
              <span className="dot" style={{ background: STATUS_COLOUR[s] }} />
              {t}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

function ListView(): ReactNode {
  const [sort, setSort] = useState<'tree' | 'year' | 'status'>('tree')
  const rows = [...TREE]
  if (sort === 'year') rows.sort((a, b) => (b[0].match(/\d{4}/)?.[0] ?? '0').localeCompare(a[0].match(/\d{4}/)?.[0] ?? '0'))
  if (sort === 'status') rows.sort((a, b) => a[2].localeCompare(b[2]))
  return (
    <div className="scroll" style={{ flex: 1 }}>
      <table className="grid">
        <thead>
          <tr>
            <th style={{ cursor: 'pointer' }} onClick={() => setSort('tree')}>Item {sort === 'tree' && '▾'}</th>
            <th>Type</th>
            <th style={{ cursor: 'pointer' }} onClick={() => setSort('status')}>Status {sort === 'status' && '▾'}</th>
            <th style={{ cursor: 'pointer' }} onClick={() => setSort('year')}>Year {sort === 'year' && '▾'}</th>
            <th>Thread</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([t, d, s]) => (
            <tr key={t} className="clickable">
              <td style={{ paddingLeft: 10 + (sort === 'tree' ? d * 18 : 0) }}>{sort === 'tree' && d > 0 ? '└ ' : ''}{t}</td>
              <td>{t.includes('lecture') ? 'Video' : t.includes('blog') ? 'Web' : t.startsWith('Note') ? 'Note' : t.includes('/') ? 'Repo' : 'Paper'}</td>
              <td style={{ color: STATUS_COLOUR[s] }}>{s}</td>
              <td>{t.match(/\d{4}/)?.[0] ?? '—'}</td>
              <td className="muted">{['Lam 2023 · GraphCast', 'Rasp 2024 · WeatherBench 2', 'Allen 2025 · Aardvark Weather'].includes(t) ? 'ML weather, sparse obs' : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
