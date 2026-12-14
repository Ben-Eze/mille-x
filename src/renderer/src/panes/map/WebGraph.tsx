// P1.2 · The Web (Library › Web › Everything): one graph of the project, like BibWeb. Papers, videos, web pages, code
// (and notes, if shown) as nodes you can tell apart by icon; status as the dot; bigger when more of your papers
// cite it. Laid out by a force simulation (d3-force) that starts where it last settled; nodes you drag stay where you
// put them. Wheel zooms around the cursor, drag the background to pan; labels shorten, then hide, as you zoom out.
// Click a node: its details (decide what to do); Ctrl+click or double-click: open it. Drag the knob on a node's
// right edge to another node to link them yourself. Missing papers (cited by several of yours) hang off the papers
// that cite them: + adds one, or searches Google Scholar when it can't be fetched.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type Simulation, type SimulationNodeDatum } from 'd3-force'
import { renameItem } from '@/components/RenameItem'
import { copyItemRef } from '@/components/SmartChips'
import { centreOn, fitView, labelLevel, pushApart, urlKey, zoomAt, type EdgeKind, type NodeKind, type View, type WebEdge, type WebNode } from '@shared/web'
import type { MapState } from '@shared/types'
import { api, authorsShort, itemById, paneFor, saveCapture, shortLabel, useData } from '@/state/data'
import { openItem, openUrl } from '@/state/open'
import { useStore } from '@/state/store'
import { STATUS_COLOURS, TYPE_LABEL } from '@/components/colours'
import { Icon, type IconName } from '@/components/icons'
import { Seg } from '@/components/ui'
import { Markdown } from '@/components/Markdown'
import { noteImageUrl } from '../notes/Notes'
import type { Ref } from '../reader/refs'
import { addMissing, refQuery, searchScholar } from './Around'
import { refKey } from '@/state/cites'
import { deleteItem } from '@/state/trash'

export const KIND_ICON: Record<NodeKind, IconName> = { paper: 'page', video: 'play', web: 'computer', code: 'code', note: 'notepad', missing: 'plus' }
export const KIND_COLOUR: Record<NodeKind, string> = { paper: 'var(--coral)', video: 'var(--red)', web: 'var(--green)', code: 'var(--teal)', note: 'var(--purple)', missing: 'var(--muted)' }
export const KIND_LABEL: Record<NodeKind, string> = { paper: 'Paper', video: 'Video', web: 'Web page', code: 'Code', note: 'Note', missing: 'Missing' }
const EDGE_COLOUR: Record<EdgeKind, string> = { cites: 'var(--edge-cites)', followed: 'var(--accent)', yours: 'var(--purple)', page: 'var(--edge-note)', note: 'var(--edge-note)', missing: 'var(--faint)' }
const EDGE_LABEL: Record<EdgeKind, string> = { cites: 'cites (its reference list)', followed: 'you followed it', yours: 'your link · click to remove', page: 'a page and its sub-note', note: 'a note links to it', missing: 'cites a paper you don’t have' }

const NODE_H = 30
/** Width in world units at full label (collisions and edge ends use it). */
const nodeW = (n: WebNode): number => Math.min(240, 52 + n.label.length * 6.4) * grow(n)
const grow = (n: WebNode): number => (n.kind === 'missing' ? 1 : 1 + Math.min(0.4, n.citedBy * 0.08))

interface SimNode extends SimulationNodeDatum {
  id: string
  w: number
}
type XY = { x: number; y: number }

/** Lays the web out: new nodes start next to a neighbour, known ones where they settled last time; pins stay put. */
function layout(nodes: WebNode[], edges: WebEdge[], start: Record<string, XY>, pins: Record<string, XY>): { sim: Simulation<SimNode, undefined>; sn: SimNode[] } {
  const near = new Map<string, string[]>()
  for (const e of edges) {
    near.set(e.a, [...(near.get(e.a) ?? []), e.b])
    near.set(e.b, [...(near.get(e.b) ?? []), e.a])
  }
  let fresh = 0
  const sn: SimNode[] = nodes.map((n, i) => {
    const pin = pins[n.id]
    const at = pin ?? start[n.id]
    if (at) return { id: n.id, w: nodeW(n), x: at.x, y: at.y, ...(pin ? { fx: pin.x, fy: pin.y } : {}) }
    fresh++
    const nb = (near.get(n.id) ?? []).map((id) => pins[id] ?? start[id]).find(Boolean)
    const a = i * 2.39996
    return { id: n.id, w: nodeW(n), x: nb ? nb.x + Math.cos(a) * 80 : Math.cos(a) * 40 * Math.sqrt(i + 1), y: nb ? nb.y + Math.sin(a) * 80 : Math.sin(a) * 40 * Math.sqrt(i + 1) }
  })
  const links = edges.map((e) => ({ source: e.a, target: e.b, kind: e.kind }))
  const sim = forceSimulation<SimNode>(sn)
    .force('link', forceLink<SimNode, (typeof links)[number]>(links).id((d) => d.id).distance((l) => (l.kind === 'missing' ? 90 : 150)).strength((l) => (l.kind === 'missing' ? 0.5 : 0.25)))
    .force('charge', forceManyBody<SimNode>().strength(-420).distanceMax(1100))
    .force('collide', forceCollide<SimNode>((d) => d.w * 0.42 + 14).strength(0.9))
    .force('x', forceX<SimNode>(0).strength(0.03))
    .force('y', forceY<SimNode>(0).strength(0.045))
    .stop()
  // a fresh layout settles fully; one that mostly knows where things were only tidies
  const ticks = fresh > nodes.length * 0.3 ? 320 : fresh ? 120 : 40
  sim.alpha(fresh > nodes.length * 0.3 ? 1 : 0.3)
  for (let i = 0; i < ticks; i++) sim.tick()
  return { sim, sn }
}

/** P1.2 · dragging a node moves only what it comes too close to: the layout's pulls and its long-range push (links,
 *  the centre, the charge) are off meanwhile, so nothing beyond touching distance moves; a node it reaches is pushed
 *  aside (and pushes the next only if that one in turn is too close). They come back when it has settled. */
const PULLS = ['link', 'charge', 'x', 'y', 'collide'] as const
/** how close two nodes may come before one pushes the other (px of space between them) */
const GAP = 14
const pulls = new WeakMap<Simulation<SimNode, undefined>, Partial<Record<(typeof PULLS)[number], unknown>>>()
function localOnly(sim: Simulation<SimNode, undefined>, on: boolean): void {
  const saved = pulls.get(sim)
  if (on && !saved) {
    pulls.set(sim, Object.fromEntries(PULLS.map((k) => [k, sim.force(k)])))
    for (const k of PULLS) sim.force(k, null)
    const sn = sim.nodes()
    sim.force('near', () => pushApart(sn, NODE_H, GAP))
  } else if (!on && saved) {
    sim.force('near', null)
    for (const k of PULLS) if (saved[k]) sim.force(k, saved[k] as Parameters<typeof sim.force>[1])
    pulls.delete(sim)
  }
}

/** Where a line from a to b leaves a node of half-width hw centred on b (so arrows show at the node's edge). */
function rim(a: XY, b: XY, hw: number, hh: number): XY {
  const dx = a.x - b.x
  const dy = a.y - b.y
  if (!dx && !dy) return b
  const t = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity, 1)
  return { x: b.x + dx * t, y: b.y + dy * t }
}

export function WebGraph({ nodes, edges, query, go }: { nodes: WebNode[]; edges: WebEdge[]; query: string; go: number }): ReactNode {
  const data = useData((s) => s.data)
  const slug = data?.project.slug ?? ''
  const sel = useStore((s) => s.panes.library.detail)
  const setSel = (id: string | null): void => useStore.getState().setPane('library', { detail: id })
  const ref = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ w: 0, h: 0 })
  const [view, setView] = useState<View | null>(null)
  const [, setFrame] = useState(0)
  const [hover, setHover] = useState<string | null>(null)
  const [linking, setLinking] = useState<{ from: string; at: XY } | null>(null)
  const [edgeMenu, setEdgeMenu] = useState<{ e: WebEdge; x: number; y: number } | null>(null)
  const [menu, setMenu] = useState<{ n: WebNode; x: number; y: number } | null>(null)
  const pos = useRef(new Map<string, XY>())
  const simRef = useRef<{ sim: Simulation<SimNode, undefined>; sn: SimNode[] } | null>(null)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])

  const web = data?.map.web ?? { pins: {}, at: {} }
  const saveWeb = (patch: Partial<NonNullable<MapState['web']>>): void => {
    const m = useData.getState().data?.map
    if (m) void api('map:save', { ...m, web: { ...(m.web ?? { pins: {}, at: {} }), ...patch } })
  }
  const snapshot = (): Record<string, XY> => Object.fromEntries([...pos.current].map(([id, p]) => [id, { x: Math.round(p.x), y: Math.round(p.y) }]))
  const saveSoon = (): void => {
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => saveWeb({ at: snapshot() }), 1500)
  }

  // Lay out when what's on the web changes (not when you only move the view).
  const sig = nodes.map((n) => n.id).join(',') + '|' + edges.map((e) => `${e.a}-${e.b}-${e.kind}`).join(',')
  const laid = useRef<{ sig: string; pins: Record<string, XY> }>({ sig: '', pins: {} })
  useEffect(() => {
    if (!nodes.length) return
    // A node dropped (its pin placed or moved): it stays there and nothing else moves (P1.2). A pin taken away, or
    // something new on the web: the layout tidies up.
    const unpinned = Object.keys(laid.current.pins).some((id) => !web.pins[id])
    const same = laid.current.sig === sig
    laid.current = { sig, pins: web.pins }
    if (simRef.current && same && !unpinned) {
      for (const d of simRef.current.sn) {
        const p = web.pins[d.id]
        if (p) (d.fx = p.x), (d.fy = p.y)
      }
      return
    }
    simRef.current?.sim.stop()
    const start: Record<string, XY> = { ...web.at, ...Object.fromEntries(pos.current) }
    const r = layout(nodes, edges, start, web.pins)
    simRef.current = r
    pos.current = new Map(r.sn.map((d) => [d.id, { x: d.x ?? 0, y: d.y ?? 0 }]))
    setFrame((f) => f + 1)
    saveSoon()
  }, [sig, JSON.stringify(web.pins)])

  // First view: the one you left (per project, this computer), else everything fitted.
  useEffect(() => {
    if (view || !box.w || !pos.current.size) return
    try {
      const v = JSON.parse(localStorage.getItem(`millex.webview.${slug}`) ?? 'null') as View | null
      if (v && Number.isFinite(v.k)) return setView(v)
    } catch {
      /* none */
    }
    setView(fitView(extents(), box.w, box.h))
  }, [box.w, pos.current.size, slug])
  useEffect(() => {
    if (!view) return
    const t = setTimeout(() => {
      try {
        localStorage.setItem(`millex.webview.${slug}`, JSON.stringify(view))
      } catch {
        /* private */
      }
    }, 400)
    return () => clearTimeout(t)
  }, [view, slug])

  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes])
  /** Both ends of every node (so fitting shows whole labels, not just their middles). */
  const extents = (): XY[] => nodes.flatMap((n) => {
    const p = pos.current.get(n.id)
    return p ? [{ x: p.x - nodeW(n) / 2, y: p.y - NODE_H }, { x: p.x + nodeW(n) / 2, y: p.y + NODE_H }] : []
  })
  const q = query.trim().toLowerCase()
  const matches = useMemo(() => (q ? new Set(nodes.filter((n) => (n.label + ' ' + (n.item?.title ?? '') + ' ' + (n.item?.authors.join(' ') ?? '') + ' ' + (n.item?.tags.join(' ') ?? '')).toLowerCase().includes(q)).map((n) => n.id)) : null), [q, nodes])
  // Enter in the search box: go to the first match
  useEffect(() => {
    if (!go || !matches?.size || !box.w) return
    const id = [...matches][0]
    const p = pos.current.get(id)
    if (p) setView(centreOn(p, box.w, box.h, Math.max(view?.k ?? 1, 1)))
    setSel(id)
  }, [go])

  const v = view ?? { x: box.w / 2, y: box.h / 2, k: 1 }
  const toWorld = (cx: number, cy: number): XY => {
    const r = ref.current!.getBoundingClientRect()
    return { x: (cx - r.left - v.x) / v.k, y: (cy - r.top - v.y) / v.k }
  }

  const onWheel = (e: React.WheelEvent): void => {
    if (!ref.current) return
    const r = ref.current.getBoundingClientRect()
    // trackpad pinch arrives as ctrl+wheel; both zoom around the cursor
    setView(zoomAt(v, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), e.clientX - r.left, e.clientY - r.top))
  }
  useEffect(() => {
    // the wheel must not scroll the page under the web
    const el = ref.current
    if (!el) return
    const stop = (e: WheelEvent): void => e.preventDefault()
    el.addEventListener('wheel', stop, { passive: false })
    return () => el.removeEventListener('wheel', stop)
  }, [])

  const panStart = (e: React.PointerEvent): void => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('.web-node, .web-panel, .web-ctl, .web-pop, .web-edge-hit')) return
    const sx = e.clientX
    const sy = e.clientY
    const v0 = v
    let moved = false
    const move = (ev: PointerEvent): void => {
      if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) > 3) moved = true
      if (moved) setView({ ...v0, x: v0.x + ev.clientX - sx, y: v0.y + ev.clientY - sy })
    }
    const up = (): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      if (!moved) {
        setSel(null)
        setMenu(null)
        setEdgeMenu(null)
      }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const open = (n: WebNode): void => {
    if (n.item) openItem(n.item)
    else if (n.url) openUrl(n.url)
    else if (n.kind === 'note') {
      useStore.getState().setPane('notes', { note: n.id.slice(5), preview: true })
      useStore.getState().openPane('notes', 'beside')
    }
  }

  /** Drag a node: the others make room (live simulation); where you drop it, it stays (a pin). */
  const nodeDown = (e: React.PointerEvent, n: WebNode): void => {
    if (e.button !== 0) return
    e.stopPropagation()
    const s = simRef.current
    const d = s?.sn.find((x) => x.id === n.id)
    const sx = e.clientX
    const sy = e.clientY
    let moved = false
    const tick = (): void => {
      if (!s) return
      for (const x of s.sn) pos.current.set(x.id, { x: x.x ?? 0, y: x.y ?? 0 })
      setFrame((f) => f + 1)
    }
    const move = (ev: PointerEvent): void => {
      if (!moved && Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) > 4) {
        moved = true
        if (s) localOnly(s.sim, true)
        s?.sim.on('tick', tick).alphaTarget(0.2).restart()
      }
      if (moved && d) {
        const w = toWorld(ev.clientX, ev.clientY)
        d.fx = w.x
        d.fy = w.y
      }
    }
    const up = (ev: PointerEvent): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      if (!moved) {
        if (ev.ctrlKey || ev.metaKey) open(n)
        else setSel(sel === n.id ? null : n.id)
        return
      }
      s?.sim.alphaTarget(0).on('end', () => {
        localOnly(s.sim, false)
        tick()
        saveSoon()
      })
      if (d?.fx != null && d.fy != null) saveWeb({ pins: { ...web.pins, [n.id]: { x: Math.round(d.fx), y: Math.round(d.fy) } }, at: snapshot() })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  /** The knob on a node's right edge: drag it to another node to link the two (your own link). */
  const knobDown = (e: React.PointerEvent, n: WebNode): void => {
    e.stopPropagation()
    e.preventDefault()
    setLinking({ from: n.id, at: toWorld(e.clientX, e.clientY) })
    const move = (ev: PointerEvent): void => setLinking({ from: n.id, at: toWorld(ev.clientX, ev.clientY) })
    const up = (ev: PointerEvent): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      setLinking(null)
      const to = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-node]')?.dataset.node
      if (to && to !== n.id && !to.startsWith('missing:')) link(n.id, to)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  const link = (a: string, b: string): void => {
    const m = useData.getState().data?.map
    if (!m) return
    if (m.links.some(([x, y]) => (x === a && y === b) || (x === b && y === a))) return useStore.getState().toast('Already linked', 'info')
    void api('map:save', { ...m, links: [...m.links, [a, b, 'related']] })
    useStore.getState().toast('Linked', 'ok')
  }
  const unlink = (e: WebEdge): void => {
    const m = useData.getState().data?.map
    if (m) void api('map:save', { ...m, links: m.links.filter(([x, y]) => !((x === e.a && y === e.b) || (x === e.b && y === e.a))) })
    setEdgeMenu(null)
  }

  // Esc: cancel a link, close menus
  useEffect(() => {
    const k = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      setLinking(null)
      setMenu(null)
      setEdgeMenu(null)
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])

  const level = labelLevel(v.k)
  // labels keep a readable size on screen as you zoom out; below that only the icon shows
  const scale = Math.min(5, Math.max(1, 0.9 / v.k))
  const near = useMemo(() => {
    const focus = hover ?? sel
    if (!focus) return null
    const s = new Set([focus])
    for (const e of edges) if (e.a === focus) s.add(e.b)
    else if (e.b === focus) s.add(e.a)
    return s
  }, [hover, sel, edges])
  const dim = (id: string): boolean => (matches ? !matches.has(id) : near ? !near.has(id) : false)

  if (!nodes.length) return <div className="muted" style={{ padding: 30 }}>Nothing to show with these filters.</div>
  const selNode = sel ? byId.get(sel) : undefined

  return (
    <div ref={ref} className="web" data-spec-id="P1.2" onPointerDown={panStart} onWheel={onWheel} onDoubleClick={(e) => { if (e.target === ref.current || (e.target as HTMLElement).classList.contains('web-world')) { const r = ref.current!.getBoundingClientRect(); setView(zoomAt(v, 1.6, e.clientX - r.left, e.clientY - r.top)) } }}>
      <div className="web-world" style={{ transform: `translate(${v.x}px, ${v.y}px) scale(${v.k})` }}>
        <svg className="web-edges" width={1} height={1}>
          <defs>
            {(Object.keys(EDGE_COLOUR) as EdgeKind[]).map((k) => (
              <marker key={k} id={`web-arrow-${k}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse" markerUnits="userSpaceOnUse">
                <path d="M0 0L10 5L0 10z" fill={EDGE_COLOUR[k]} />
              </marker>
            ))}
          </defs>
          {edges.map((e) => {
            const A = pos.current.get(e.a)
            const B = pos.current.get(e.b)
            const na = byId.get(e.a)
            const nb = byId.get(e.b)
            if (!A || !B || !na || !nb) return null
            const hwB = (level === 'icon' ? 14 : (nodeW(nb) / 2) * (level === 'short' ? 0.6 : 1)) * scale
            const hwA = (level === 'icon' ? 14 : (nodeW(na) / 2) * (level === 'short' ? 0.6 : 1)) * scale
            const p1 = rim(B, A, hwA, (NODE_H / 2) * scale)
            const p2 = rim(A, B, hwB, (NODE_H / 2) * scale)
            const faint = dim(e.a) || dim(e.b)
            const lit = near && near.has(e.a) && near.has(e.b) && !matches
            return (
              <g key={`${e.a}|${e.b}`} opacity={faint ? 0.12 : 1}>
                <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke={EDGE_COLOUR[e.kind]} strokeWidth={lit ? 2.6 : e.kind === 'followed' || e.kind === 'yours' || e.kind === 'page' ? 2 : 1.3} strokeDasharray={e.kind === 'missing' ? '5 5' : undefined} vectorEffect="non-scaling-stroke" markerEnd={e.kind === 'cites' || e.kind === 'followed' || e.kind === 'missing' ? `url(#web-arrow-${e.kind})` : undefined} />
                <line className="web-edge-hit" x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke="transparent" strokeWidth={12} vectorEffect="non-scaling-stroke" onPointerDown={(ev) => ev.stopPropagation()} onClick={(ev) => e.kind === 'yours' && setEdgeMenu({ e, x: ev.clientX, y: ev.clientY })} style={{ cursor: e.kind === 'yours' ? 'pointer' : 'default' }}>
                  <title>{EDGE_LABEL[e.kind]}</title>
                </line>
              </g>
            )
          })}
          {linking && pos.current.get(linking.from) && <line x1={pos.current.get(linking.from)!.x} y1={pos.current.get(linking.from)!.y} x2={linking.at.x} y2={linking.at.y} stroke="#B59CFF" strokeWidth={2} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />}
        </svg>
        {nodes.map((n) => {
          const p = pos.current.get(n.id)
          if (!p) return null
          const it = n.item
          const show = hover === n.id || sel === n.id || matches?.has(n.id) ? 'full' : level
          const text = show === 'full' ? n.label : show === 'short' ? (it ? shortLabel(it).split(' · ')[0] : n.label.slice(0, 18)) : ''
          const unread = n.status === 'unread'
          return (
            <div
              key={n.id}
              data-node={n.id}
              className={`web-node k-${n.kind}${sel === n.id ? ' sel' : ''}${n.status === 'key' ? ' key' : ''}${show === 'icon' ? ' icon' : ''}${web.pins[n.id] ? ' pinned' : ''}`}
              style={{ left: p.x, top: p.y, transform: `translate(-50%, -50%) scale(${scale * grow(n)})`, opacity: dim(n.id) ? 0.22 : 1, zIndex: sel === n.id || hover === n.id ? 4 : 2 }}
              title={it ? `${it.title}\n${KIND_LABEL[n.kind]}${it.year ? ` · ${it.year}` : ''} · ${it.status}${n.citedBy ? ` · cited by ${n.citedBy} of yours` : ''}\nclick: details · Ctrl+click / double-click: open · drag: move` : n.url ? `${n.label}\n${n.url}\nLinked in ${n.citedBy} of your notes, not in your library · click for more` : n.kind === 'missing' ? `${n.label}\nCited by ${n.citedBy} of your papers, not in your library · click for more` : n.label}
              onPointerDown={(e) => nodeDown(e, n)}
              onDoubleClick={(e) => { e.stopPropagation(); open(n) }}
              onPointerEnter={() => setHover(n.id)}
              onPointerLeave={() => setHover((h) => (h === n.id ? null : h))}
              onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setMenu({ n, x: e.clientX, y: e.clientY }) }}
            >
              <span className="web-ic" style={{ color: KIND_COLOUR[n.kind] }}><Icon name={KIND_ICON[n.kind]} size={13} /></span>
              {n.status && <span className="dot" style={{ background: unread ? 'transparent' : STATUS_COLOURS[n.status], boxShadow: `inset 0 0 0 1.5px ${STATUS_COLOURS[n.status]}` }} />}
              {text && <span className="t">{text}</span>}
              {n.kind === 'missing' && show !== 'icon' && <span className="web-count">{n.citedBy}</span>}
              {n.kind !== 'missing' && <span className="web-knob" title="Drag to another paper to link them" onPointerDown={(e) => knobDown(e, n)} />}
            </div>
          )
        })}
      </div>

      <div className="web-ctl" data-spec-id="P1.6" style={selNode ? { right: 324 } : undefined}>
        <button className="btn icon" title="Zoom in" onClick={() => setView(zoomAt(v, 1.4, box.w / 2, box.h / 2))}><Icon name="plus" size={14} /></button>
        <button className="btn icon" title="Zoom out" onClick={() => setView(zoomAt(v, 1 / 1.4, box.w / 2, box.h / 2))}><span style={{ width: 14, textAlign: 'center', fontWeight: 700 }}>−</span></button>
        <button className="btn icon" title="Show everything" onClick={() => setView(fitView(extents(), box.w, box.h))}><Icon name="target" size={14} /></button>
      </div>
      <WebLegend />

      {selNode && <WebPanel n={selNode} edges={edges} byId={byId} pinned={!!web.pins[selNode.id]} onOpen={() => { open(selNode); if (!selNode.item) setSel(null) /* the note opens beside: the panel would cover it */ }} onUnpin={() => { const pins = { ...web.pins }; delete pins[selNode.id]; saveWeb({ pins }) }} onSelect={(id) => { setSel(id); const p = pos.current.get(id); if (p && box.w) setView(centreOn(p, box.w, box.h, v.k)) }} />}

      {edgeMenu && (
        <div className="popover fadein web-pop" style={{ left: edgeMenu.x, top: edgeMenu.y, width: 200 }}>
          <div className="grp">Your link</div>
          <div className="menu-item" style={{ color: 'var(--bad)' }} onClick={() => unlink(edgeMenu.e)}>Remove this link</div>
        </div>
      )}
      {menu && (
        <div className="popover fadein web-pop" style={{ left: menu.x, top: menu.y, width: 220 }} onMouseLeave={() => setMenu(null)}>
          {menu.n.item && <div className="menu-item" onClick={() => { open(menu.n); setMenu(null) }}>Open <span className="muted" style={{ marginLeft: 'auto', fontSize: 11 }}>Ctrl+click</span></div>}
          {menu.n.item && <div className="menu-item" onClick={() => { useStore.getState().setPane('library', { lens: 'around', focus: menu.n.id, detail: null }); setMenu(null) }}>Around this paper</div>}
          {menu.n.item && <div className="menu-item" onClick={() => { void copyItemRef(menu.n.item!); setMenu(null) }}>Copy <span className="muted" style={{ marginLeft: 'auto', fontSize: 11 }}>paste in a note: its card</span></div>}
          {menu.n.item && <div className="menu-item" onClick={() => { renameItem(menu.n.id, document.querySelector(`[data-node="${CSS.escape(menu.n.id)}"]`)); setMenu(null) }}>Rename <span className="muted" style={{ marginLeft: 'auto', fontSize: 11 }}>F2</span></div>}
          {web.pins[menu.n.id] && <div className="menu-item" onClick={() => { const pins = { ...web.pins }; delete pins[menu.n.id]; saveWeb({ pins }); setMenu(null) }}>Let the layout place it</div>}
          {menu.n.item && (
            <>
              <div className="grp">Status</div>
              <div className="row-flex" style={{ padding: '4px 10px' }}>{(['unread', 'reading', 'read', 'key'] as const).map((s) => <span key={s} title={s} className="dot" style={{ width: 14, height: 14, background: STATUS_COLOURS[s], cursor: 'pointer' }} onClick={() => { void api('item:update', menu.n.id, { status: s }); setMenu(null) }} />)}</div>
              <div className="menu-item row-flex danger" style={{ gap: 8, marginTop: 2 }} onClick={() => { const it = menu.n.item!; setMenu(null); void deleteItem(it) }}><Icon name="bin" size={14} />Delete</div>
            </>
          )}
        </div>
      )}
    </div>
  )
}

/** The details of the selected node: enough to decide what to do with it (like the List's drawer). */
function WebPanel({ n, edges, byId, pinned, onOpen, onUnpin, onSelect }: { n: WebNode; edges: WebEdge[]; byId: Map<string, WebNode>; pinned: boolean; onOpen: () => void; onUnpin: () => void; onSelect: (id: string) => void }): ReactNode {
  const it = n.item ? itemById(n.item.id) ?? n.item : undefined
  // a note: its text, as the Notes preview shows it (read when it's picked, and again when notes change on disk)
  const noteName = n.kind === 'note' ? n.id.slice(5) : null
  const noteMeta = useData((d) => (noteName ? d.data?.notes.find((x) => x.name === noteName) : undefined))
  const [noteText, setNoteText] = useState<string | null>(null)
  useEffect(() => {
    if (!noteName) return
    let live = true
    setNoteText(null)
    void api<string>('notes:read', noteName).then((t) => live && setNoteText(t), () => live && setNoteText(''))
    return () => {
      live = false
    }
  }, [noteName, noteMeta?.updated])
  const nb = (kind: EdgeKind[], dir?: 'out' | 'in'): WebNode[] =>
    edges
      .filter((e) => kind.includes(e.kind) && ((dir !== 'in' && e.a === n.id) || (dir !== 'out' && e.b === n.id)))
      .map((e) => byId.get(e.a === n.id ? e.b : e.a))
      .filter((x): x is WebNode => !!x)
  const row = (x: WebNode): ReactNode => (
    <div key={x.id} className="web-rel" onClick={() => onSelect(x.id)} title={x.item?.title ?? x.label}>
      <span style={{ color: KIND_COLOUR[x.kind], display: 'grid' }}><Icon name={KIND_ICON[x.kind]} size={12} /></span>
      {x.status && <span className="dot" style={{ width: 6, height: 6, background: STATUS_COLOURS[x.status] }} />}
      <span className="t">{x.label}</span>
    </div>
  )
  const close = (): void => useStore.getState().setPane('library', { detail: null })
  // P5.18 · a page your notes link to that isn't in the library
  if (n.kind === 'missing' && n.url) {
    const url = n.url
    const dismiss = (): void => {
      const m = useData.getState().data?.map
      if (m) void api('map:save', { ...m, dismissed: [...m.dismissed, `url:${urlKey(url)}`] })
      close()
    }
    const add = (): void =>
      void saveCapture(url)
        .then((it) => {
          useStore.getState().toast(`Added to your library · ${shortLabel(it)}`, 'ok')
          close()
        })
        .catch((e) => useStore.getState().toast(`Couldn't add it · ${e instanceof Error ? e.message : String(e)}`, 'warn'))
    return (
      <div className="web-panel" data-spec-id="P5.18" onPointerDown={(e) => e.stopPropagation()}>
        <div className="row-flex"><span className="web-kind">LINKED IN YOUR NOTES</span><span className="grow" /><button className="btn icon ghost sm" onClick={close}><Icon name="close" size={13} /></button></div>
        <strong className="web-title">{n.label}</strong>
        <span className="muted" style={{ fontSize: 12, lineHeight: 1.45, wordBreak: 'break-all' }}>{url}</span>
        {nb(['missing']).length > 0 && <span className="label" style={{ marginTop: 6 }}>Linked from</span>}
        {nb(['missing']).map(row)}
        <div className="row-flex" style={{ flexWrap: 'wrap', marginTop: 8 }}>
          <button className="btn pri" onClick={add}>Add to library</button>
          <button className="btn" onClick={() => openUrl(url)}>Open</button>
          <button className="btn ghost" onClick={dismiss}>Not interested</button>
        </div>
      </div>
    )
  }
  if (n.kind === 'missing' && n.miss) {
    const r = n.miss.ref as Ref
    const dismiss = (): void => {
      const m = useData.getState().data?.map
      if (m) void api('map:save', { ...m, dismissed: [...m.dismissed, refKey(r)] })
      close()
    }
    return (
      <div className="web-panel" data-spec-id="P1.5" onPointerDown={(e) => e.stopPropagation()}>
        <div className="row-flex"><span className="web-kind">MISSING</span><span className="grow" /><button className="btn icon ghost sm" onClick={close}><Icon name="close" size={13} /></button></div>
        <strong className="web-title">{r.title ?? refQuery(r)}</strong>
        <span className="muted" style={{ fontSize: 12, lineHeight: 1.45 }}>{r.text}</span>
        <span className="label" style={{ marginTop: 6 }}>Cited by {n.miss.count} of your papers</span>
        {nb(['missing']).map(row)}
        <div className="row-flex" style={{ flexWrap: 'wrap', marginTop: 8 }}>
          <button className="btn pri" onClick={() => void addMissing(n.miss as never)}>{r.arxiv || r.doi ? 'Fetch and add' : 'Search Google Scholar'}</button>
          {(r.arxiv || r.doi) && <button className="btn" onClick={() => searchScholar(r, n.miss!.citedIn)}>Google Scholar</button>}
          <button className="btn ghost" onClick={dismiss}>Not interested</button>
        </div>
      </div>
    )
  }
  return (
    <div className="web-panel" data-spec-id="P1.2" onPointerDown={(e) => e.stopPropagation()}>
      <div className="row-flex">
        <span style={{ color: KIND_COLOUR[n.kind], display: 'grid' }}><Icon name={KIND_ICON[n.kind]} size={14} /></span>
        <span className="web-kind">{it ? TYPE_LABEL[it.type] : KIND_LABEL[n.kind]}</span>
        {pinned && <button className="btn sm ghost" title="Placed by you · click to let the layout place it" onClick={onUnpin}><Icon name="pin" size={12} /></button>}
        <span className="grow" />
        <button className="btn icon ghost sm" onClick={close}><Icon name="close" size={13} /></button>
      </div>
      <strong className="web-title">{it?.title ?? n.label}</strong>
      {it && (it.authors.length > 0 || it.year) && <span className="muted" style={{ fontSize: 12 }}>{[it.authors.length ? authorsShort(it) : '', it.year, it.venue].filter(Boolean).join(' · ')}</span>}
      {it && <Seg options={['unread', 'reading', 'read', 'key'] as const} value={it.status} onChange={(s) => api('item:update', it.id, { status: s })} labels={{ unread: 'Unread', reading: 'Reading', read: 'Read', key: 'Key' }} />}
      {it?.abstract && <span className="web-abs">{it.abstract}</span>}
      {noteName && (
        <div className="web-note" title="Double-click to open it in Notes" onDoubleClick={onOpen}>
          {noteText === null ? <span className="muted">…</span> : noteText.trim() ? <Markdown src={noteText.replace(/^#\s+.*\n+/, '')} h={{ resolveImg: noteImageUrl }} /> : <span className="muted">Empty note</span>}
        </div>
      )}
      <div className="row-flex" style={{ flexWrap: 'wrap', marginTop: 2 }}>
        <button className="btn pri" onClick={onOpen} disabled={!it && !noteName} title={noteName ? 'Open it in Notes, beside' : undefined}>{it && paneFor(it) === 'reader' ? 'Read' : 'Open'}</button>
        {it && <button className="btn" onClick={() => useStore.getState().setPane('library', { lens: 'around', focus: it.id, detail: null })}>Around</button>}
      </div>
      {[['Cites', nb(['cites', 'missing'], 'out')], ['Cited by', nb(['cites'], 'in')], ['You followed', nb(['followed'])], ['Your links', nb(['yours'])], ['Part of', nb(['page'], 'in')], ['Sub-notes', nb(['page'], 'out')], [noteName ? 'Links' : 'Notes', nb(['note'])]].map(([title, list]) =>
        (list as WebNode[]).length ? (
          <div key={title as string} className="col-flex" style={{ gap: 2 }}>
            <span className="label" style={{ marginTop: 6 }}>{title as string} · {(list as WebNode[]).length}</span>
            {(list as WebNode[]).slice(0, 8).map(row)}
          </div>
        ) : null
      )}
    </div>
  )
}

function WebLegend(): ReactNode {
  const kinds: NodeKind[] = ['paper', 'video', 'web', 'code', 'missing']
  return (
    <div className="web-legend muted">
      {kinds.map((k) => <span key={k} className="row-flex" style={{ gap: 3 }}><span style={{ color: KIND_COLOUR[k], display: 'grid' }}><Icon name={KIND_ICON[k]} size={11} /></span>{KIND_LABEL[k]}</span>)}
      <span className="sep" />
      {(['unread', 'reading', 'read', 'key'] as const).map((s) => <span key={s} className="row-flex" style={{ gap: 3 }}><span className="dot" style={{ width: 7, height: 7, background: s === 'unread' ? 'transparent' : STATUS_COLOURS[s], boxShadow: `inset 0 0 0 1.5px ${STATUS_COLOURS[s]}` }} />{s}</span>)}
      <span className="sep" />
      {(['cites', 'followed', 'yours'] as const).map((k) => <span key={k}><span style={{ color: EDGE_COLOUR[k] }}>━</span> {k === 'yours' ? 'your links' : k}</span>)}
    </div>
  )
}
