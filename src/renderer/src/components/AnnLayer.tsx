// D1.3 / P4 · What's drawn on a page, the same in the laptop's Reader and on the iPad: ink strokes (freehand, dashed,
// lines, arrows), a graph's edges and nodes with their labels, text boxes. SVG elements for the caller's own <svg>
// (page pixels w × h). Labels and text take $…$ maths (KaTeX). Plus the paper of an inserted page.
//
// Strokes are worked out in a fixed page space (800 wide, INK_BASE_WIDTH) and scaled to the page, so zooming
// doesn't redo any of them; a stroke is only worked out again when it changes. The stroke being drawn goes straight
// into its own small SVG (paintLive), not through React, with the same parts as the finished one (strokeParts), so
// nothing shifts when the pen lifts.
import { memo, type ReactNode } from 'react'
import katex from 'katex'
import 'katex/dist/katex.min.css'
import type { AnnObject, InkStroke } from '@shared/types'
import { INK_BASE_WIDTH, arrowHead, dashArray, strokeGeometry } from '@shared/ink'
import { edgeEnds, type Node } from '@shared/graph'

/** The page height in stroke space (800 wide), for a page of this aspect (or these pixels). */
export const baseHeight = (aspect: number): number => Math.round(INK_BASE_WIDTH * aspect)

const mathCache = new Map<string, string>()
/** Text with $…$ maths, as HTML (remembered: KaTeX is slow to run on every redraw). */
export function mathHtml(text: string): string {
  const hit = mathCache.get(text)
  if (hit !== undefined) return hit
  const html = renderMath(text)
  if (mathCache.size > 500) mathCache.clear()
  mathCache.set(text, html)
  return html
}
function renderMath(text: string): string {
  const esc = (s: string): string => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!)
  return text
    .split(/(\$[^$]+\$)/g)
    .map((part) => {
      if (/^\$[^$]+\$$/.test(part)) {
        try {
          return katex.renderToString(part.slice(1, -1), { throwOnError: false })
        } catch {
          return esc(part)
        }
      }
      return esc(part).replace(/\n/g, '<br/>')
    })
    .join('')
}

export type StrokeLike = Pick<InkStroke, 'points' | 'tool' | 'colour' | 'width' | 'dash' | 'shape' | 'arrow' | 'v' | 'head'>

/** One SVG path of a stroke: its outline (filled), its centre line or its arrowheads (stroked). */
export interface StrokePart {
  d: string
  fill?: string
  stroke?: string
  width?: number
  dash?: string
  cap?: 'round' | 'butt'
}

/** The paths that draw a stroke, and the group's opacity (the highlighter is see-through and multiplies). */
export function strokeParts(s: StrokeLike, w: number, h: number, live = false): { parts: StrokePart[]; opacity: number; multiply: boolean } {
  const g = strokeGeometry(s, w, h, live)
  const hl = s.tool === 'highlighter'
  const parts: StrokePart[] = []
  if (g.fill) parts.push({ d: g.fill, fill: s.colour })
  if (g.line) parts.push({ d: g.line, stroke: s.colour, width: g.width, dash: g.dash, cap: hl && !s.dash ? 'butt' : 'round' })
  if (g.head) parts.push({ d: g.head, stroke: s.colour, width: g.width, cap: 'round' })
  return { parts, opacity: hl ? 0.38 : 1, multiply: hl }
}

/** One stroke (worked out again only when it, or the page size, changes). */
export const StrokeShape = memo(function StrokeShape({ s, w, h, live = false, faded = false }: { s: StrokeLike; w: number; h: number; live?: boolean; faded?: boolean }): ReactNode {
  const { parts, opacity, multiply } = strokeParts(s, w, h, live)
  return (
    <g opacity={opacity * (faded ? 0.45 : 1)} style={multiply ? { mixBlendMode: 'multiply' } : undefined}>
      {parts.map((p, i) => (
        <path key={i} d={p.d} fill={p.fill ?? 'none'} stroke={p.stroke} strokeWidth={p.width} strokeLinecap={p.cap} strokeLinejoin={p.stroke ? 'round' : undefined} strokeDasharray={p.dash} />
      ))}
    </g>
  )
})

const SVG_NS = 'http://www.w3.org/2000/svg'
const LIVE_CHUNK = 400
/** The frozen start of the long stroke being drawn, per live SVG. */
const frozenLive = new WeakMap<SVGSVGElement, { cut: number; first: unknown; parts: StrokePart[] }>()
/** What's being drawn right now, straight into the page's live SVG (whose viewBox is the stroke space): a stroke,
 *  the eraser's ring or the lasso. No React: this runs for every Pencil event. */
export type LivePaint =
  | { kind: 'stroke'; s: StrokeLike }
  | { kind: 'ring'; x: number; y: number; r: number }
  /** `open`: a freeform lasso while it's drawn (no line back to the start until the pen lifts) */
  | { kind: 'lasso'; poly: [number, number][]; open?: boolean }
  /** the laser: a dot where the pen is, and the line behind it (if any); `fade` 1 → 0 as it goes */
  | { kind: 'laser'; x: number; y: number; trail?: [number, number][][]; fade?: number }
export function paintLive(svg: SVGSVGElement, what: LivePaint | null, aspect: number): void {
  const W = INK_BASE_WIDTH
  const H = baseHeight(aspect)
  let g = svg.firstElementChild as SVGGElement | null
  if (!g) {
    g = document.createElementNS(SVG_NS, 'g')
    svg.appendChild(g)
  }
  const els: { tag: string; attrs: Record<string, string> }[] = []
  let opacity = 1
  let multiply = false
  if (what?.kind === 'stroke') {
    // A long solid pen stroke: the start is worked out once (frozen in chunks of 400 points) and only the rest
    // again on each event, so a long scribble costs no more per event than a short one. Solid ink over solid ink
    // looks the same, so the join doesn't show; the saved stroke is drawn whole.
    const s = what.s
    const n = s.points.length
    const chunked = n > LIVE_CHUNK + 200 && s.tool === 'pen' && !s.dash && !s.shape
    const cut = chunked ? Math.floor((n - 200) / LIVE_CHUNK) * LIVE_CHUNK : 0
    let frozen: StrokePart[] = []
    if (cut) {
      const memo = frozenLive.get(svg)
      if (memo && memo.cut === cut && memo.first === s.points[0]) frozen = memo.parts
      else {
        frozen = strokeParts({ ...s, arrow: undefined, points: s.points.slice(0, cut + 1) }, W, H, true).parts
        frozenLive.set(svg, { cut, first: s.points[0], parts: frozen })
      }
    }
    const sp = strokeParts(cut ? { ...s, points: s.points.slice(cut) } : s, W, H, true)
    sp.parts.unshift(...frozen)
    opacity = sp.opacity
    multiply = sp.multiply
    for (const p of sp.parts) {
      const a: Record<string, string> = { d: p.d, fill: p.fill ?? 'none' }
      if (p.stroke) Object.assign(a, { stroke: p.stroke, 'stroke-width': String(p.width), 'stroke-linecap': p.cap ?? 'round', 'stroke-linejoin': 'round' })
      if (p.dash) a['stroke-dasharray'] = p.dash
      els.push({ tag: 'path', attrs: a })
    }
  } else if (what?.kind === 'ring') {
    els.push({ tag: 'circle', attrs: { cx: String(what.x * W), cy: String(what.y * H), r: String(what.r * W), fill: 'rgba(255,255,255,.25)', stroke: '#555', 'stroke-width': '1.2', 'stroke-dasharray': '4 3', 'vector-effect': 'non-scaling-stroke' } })
  } else if (what?.kind === 'lasso') {
    const points = what.poly.map(([x, y]) => `${(x * W).toFixed(1)},${(y * H).toFixed(1)}`).join(' ')
    els.push(
      what.open
        ? { tag: 'polyline', attrs: { points, fill: 'none', stroke: '#2B5DA8', 'stroke-width': '1.5', 'stroke-dasharray': '6 5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'vector-effect': 'non-scaling-stroke' } }
        : { tag: 'polygon', attrs: { points, fill: 'rgba(127,184,255,.08)', stroke: '#2B5DA8', 'stroke-width': '1.5', 'stroke-dasharray': '6 5', 'vector-effect': 'non-scaling-stroke' } }
    )
  } else if (what?.kind === 'laser') {
    const f = what.fade ?? 1
    // a slow, faint breathing (1.8 s), so it reads as light rather than ink
    const pulse = 0.5 + 0.5 * Math.sin((performance.now() / 1800) * 2 * Math.PI)
    const round = { fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'vector-effect': 'non-scaling-stroke' }
    // the line: each time the Pencil went down, a piece of its own, smoothed; its colour runs from a deep rose at the
    // tail to a hot red-orange at the nib, and it grows brighter towards the nib
    const segs = (what.trail ?? []).filter((t) => t.length > 1).map((t) => laserSmooth(t.map(([x, y]) => [x * W, y * H] as [number, number])))
    const path = (p: [number, number][]): string => 'M' + p.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L')
    segs.forEach((p, si) => {
      const last = si === segs.length - 1
      const K = last ? Math.min(14, Math.max(1, Math.floor(p.length / 3))) : 1
      for (let k = 0; k < K; k++) {
        const piece = p.slice(Math.floor((k * (p.length - 1)) / K), Math.floor(((k + 1) * (p.length - 1)) / K) + 1)
        if (piece.length < 2) continue
        const u = last ? (k + 1) / K : 0.15
        const d = path(piece)
        // the pieces meet flat (round ends would overlap and bead the see-through line); the line's own ends stay round
        const cap = { 'stroke-linecap': K === 1 ? 'round' : k === 0 || k === K - 1 ? 'round' : 'butt' }
        els.push({ tag: 'path', attrs: { ...round, d, stroke: laserMix(u), 'stroke-opacity': String((0.1 + 0.16 * u + 0.06 * pulse) * f), 'stroke-width': String(7 + 2.5 * pulse), ...cap } })
        els.push({ tag: 'path', attrs: { ...round, d, stroke: laserMix(u), 'stroke-opacity': String((0.45 + 0.5 * u) * f), 'stroke-width': '2.6', ...cap } })
        if (u > 0.6) els.push({ tag: 'path', attrs: { ...round, d, stroke: '#FFE3D6', 'stroke-opacity': String((u - 0.6) * 1.5 * 0.7 * f), 'stroke-width': '0.9', ...cap } })
      }
    })
    // the dot: a soft halo (rings fading outwards), the red, a white-hot centre
    const cx = String(what.x * W)
    const cy = String(what.y * H)
    els.push({ tag: 'circle', attrs: { cx, cy, r: String(7 + 1.6 * pulse), fill: '#FF3B5C', 'fill-opacity': String((0.07 + 0.04 * pulse) * f) } })
    els.push({ tag: 'circle', attrs: { cx, cy, r: String(4.6 + 0.6 * pulse), fill: '#FF4A3D', 'fill-opacity': String(0.2 * f) } })
    els.push({ tag: 'circle', attrs: { cx, cy, r: '2.4', fill: laserMix(1), 'fill-opacity': String(f) } })
    els.push({ tag: 'circle', attrs: { cx, cy, r: '1', fill: '#FFF4EE', 'fill-opacity': String(0.9 * f) } })
  }
  // reuse the elements there (same tag in the same place), drop the rest
  els.forEach((e, i) => {
    let el = g!.children[i] as SVGElement | undefined
    if (!el || el.tagName !== e.tag) {
      const fresh = document.createElementNS(SVG_NS, e.tag)
      if (el) g!.replaceChild(fresh, el)
      else g!.appendChild(fresh)
      el = fresh
    }
    for (const at of [...el.attributes]) if (!(at.name in e.attrs)) el.removeAttribute(at.name)
    for (const [k, v] of Object.entries(e.attrs)) if (el.getAttribute(k) !== v) el.setAttribute(k, v)
  })
  while (g.children.length > els.length) g.lastElementChild!.remove()
  g.setAttribute('opacity', String(opacity))
  svg.style.mixBlendMode = multiply ? 'multiply' : ''
  // (its own compositing layer comes from its page, .ink-live.near, made when the page comes near: making one as the
  // pen lands held back the first frames of every stroke)
}

/** The laser's colour at u (0 tail → 1 nib): deep rose → hot red-orange. */
function laserMix(u: number): string {
  const a = [230, 30, 90]
  const b = [255, 92, 48]
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * u)).join(',')})`
}

/** The laser's line, smoothed: a light average, then corners cut twice (Chaikin), ends kept. */
function laserSmooth(p: [number, number][]): [number, number][] {
  let q = p.length < 3 ? p : p.map((v, i) => (i === 0 || i === p.length - 1 ? v : ([(p[i - 1][0] + 2 * v[0] + p[i + 1][0]) / 4, (p[i - 1][1] + 2 * v[1] + p[i + 1][1]) / 4] as [number, number])))
  for (let n = 0; n < 2 && q.length > 2; n++) {
    const o: [number, number][] = [q[0]]
    for (let i = 0; i < q.length - 1; i++) {
      const [a, b] = [q[i], q[i + 1]]
      o.push([0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]], [0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]])
    }
    o.push(q[q.length - 1])
    q = o
  }
  return q
}

/** A label (maths allowed) centred on (x, y). */
function Label({ x, y, text, size, colour }: { x: number; y: number; text: string; size: number; colour: string }): ReactNode {
  const W = Math.max(120, text.length * size)
  return (
    <foreignObject x={x - W / 2} y={y - size * 0.9} width={W} height={size * 1.9} style={{ overflow: 'visible', pointerEvents: 'none' }}>
      <div className="ann-label" style={{ font: `${size}px/1.4 var(--serif, Georgia, serif)`, color: colour, textAlign: 'center', whiteSpace: 'nowrap' }} dangerouslySetInnerHTML={{ __html: mathHtml(text) }} />
    </foreignObject>
  )
}

/** A label starting at (x, y), to the right of what it names. */
function LabelBeside({ x, y, text, size, colour }: { x: number; y: number; text: string; size: number; colour: string }): ReactNode {
  return (
    <foreignObject x={x} y={y - size * 0.95} width={Math.max(120, text.length * size)} height={size * 1.9} style={{ overflow: 'visible', pointerEvents: 'none' }}>
      <div className="ann-label" style={{ font: `${size}px/1.4 var(--serif, Georgia, serif)`, color: colour, whiteSpace: 'nowrap' }} dangerouslySetInnerHTML={{ __html: mathHtml(text) }} />
    </foreignObject>
  )
}

/** Edges, nodes and text boxes on one page. `selected`: ids drawn highlighted. */
export function Objects({ objects, w, h, selected, pending }: { objects: AnnObject[]; w: number; h: number; selected?: Set<string>; pending?: string | null }): ReactNode {
  const nodes = objects.filter((o): o is Node => o.kind === 'node')
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const k = w / 800
  const sel = (id: string): boolean => !!selected?.has(id)
  return (
    <>
      {objects.map((o) => {
        if (o.kind !== 'edge') return null
        const a = byId.get(o.from)
        const b = byId.get(o.to)
        if (!a || !b) return null
        const e = edgeEnds(a, b, w, h)
        if (!e) return null
        const [x1, y1, x2, y2] = e
        const width = 2 * k * (o.width ?? 1)
        const len = Math.hypot(x2 - x1, y2 - y1) || 1
        const [ux, uy] = [(x2 - x1) / len, (y2 - y1) / len]
        return (
          <g key={o.id}>
            {sel(o.id) && <path d={`M${x1} ${y1}L${x2} ${y2}`} stroke="#7FB8FF" strokeWidth={width + 7 * k} strokeOpacity={0.35} strokeLinecap="round" />}
            <path d={`M${x1} ${y1}L${x2} ${y2}`} stroke={o.colour} strokeWidth={width} strokeLinecap="round" strokeDasharray={o.dash ? dashArray(len, width) : undefined} />
            {/* an open arrowhead, as the pen's arrows */}
            {o.arrow && <path d={arrowHead(x1, y1, x2, y2, width)} fill="none" stroke={o.colour} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" />}
            {o.label && <Label x={(x1 + x2) / 2 - uy * 12 * k} y={(y1 + y2) / 2 + ux * 12 * k} text={o.label} size={13 * k} colour={o.colour} />}
          </g>
        )
      })}
      {nodes.map((n) => {
        const r = n.r * w
        // Solid dots, the label beside them (to the right, a little up)
        const size = Math.max(11 * k, Math.min(16 * k, 10 * k + r * 0.5))
        return (
          <g key={n.id}>
            {(sel(n.id) || pending === n.id) && <circle cx={n.x * w} cy={n.y * h} r={r + 5 * k} fill="none" stroke={pending === n.id ? '#F2A541' : '#7FB8FF'} strokeWidth={3 * k} strokeOpacity={0.8} />}
            <circle cx={n.x * w} cy={n.y * h} r={r} fill={n.fill ?? n.colour} />
            {n.label && <LabelBeside x={n.x * w + r + 4 * k} y={n.y * h - r * 0.6} text={n.label} size={size} colour={n.colour} />}
          </g>
        )
      })}
      {objects.map((o) =>
        o.kind === 'image' ? (
          <g key={o.id}>
            <image href={o.src} x={o.x * w} y={o.y * h} width={o.w * w} height={o.h * h} preserveAspectRatio="none" />
            {sel(o.id) && <rect x={o.x * w - 2} y={o.y * h - 2} width={o.w * w + 4} height={o.h * h + 4} fill="none" stroke="rgba(127,184,255,.8)" strokeWidth={2} />}
          </g>
        ) : null
      )}
      {objects.map((o) =>
        o.kind === 'text' ? (
          <foreignObject key={o.id} x={o.x * w} y={o.y * h} width={Math.max(40, (1 - o.x) * w)} height={o.size * w * 1.5 * Math.max(1, o.text.split('\n').length)} style={{ overflow: 'visible', pointerEvents: 'none' }}>
            <div className="ann-label" style={{ font: `${o.size * w}px/1.4 var(--font, system-ui)`, color: o.colour, whiteSpace: 'pre-wrap', outline: sel(o.id) ? '2px solid rgba(127,184,255,.7)' : undefined }} dangerouslySetInnerHTML={{ __html: mathHtml(o.text) }} />
          </foreignObject>
        ) : null
      )}
    </>
  )
}

/** Strokes and objects of a page, unchanged unless they change (pages that aren't being drawn on don't redraw).
 *  Strokes are worked out in stroke space (800 × baseHeight) and scaled to the page's w × h; `aspect`, when given,
 *  fixes that space exactly (otherwise it's taken from w and h). */
export const AnnShapes = memo(function AnnShapes({ strokes, objects, w, h, aspect, selected, pending, faded, shift }: { strokes: InkStroke[]; objects: AnnObject[]; w: number; h: number; aspect?: number; selected?: Set<string>; pending?: string | null; faded?: Set<string>; shift?: [number, number] }): ReactNode {
  const W = INK_BASE_WIDTH
  const H = baseHeight(aspect ?? h / w)
  // `shift`: the selected strokes slide by it as they are (while being moved: smooth, nothing worked out again)
  const slide = shift ? `translate(${shift[0] * W} ${shift[1] * H})` : undefined
  return (
    <>
      <g transform={`scale(${w / W} ${h / H})`}>
        {strokes.map((s) => (
          <g key={s.id} transform={slide && selected?.has(s.id) ? slide : undefined}>
            {selected?.has(s.id) && <SelectedStroke s={s} W={W} H={H} />}
            <StrokeShape s={s} w={W} h={H} faded={faded?.has(s.id)} />
          </g>
        ))}
      </g>
      <Objects objects={objects} w={w} h={h} selected={selected} pending={pending} />
    </>
  )
})

/** A selected stroke's glow: the stroke, wider, pale blue, behind it. */
const SelectedStroke = memo(function SelectedStroke({ s, W, H }: { s: InkStroke; W: number; H: number }): ReactNode {
  return <StrokeShape s={{ ...s, colour: '#7FB8FF', width: (s.width ?? 1) * 2.4, tool: 'pen', dash: false, arrow: undefined }} w={W} h={H} faded />
})

/** The paper of an inserted page: blank, lined (ruled like a notebook) or squared. `strip`: a strip set into a page
 *  (ruled from near the top, no margin line). */
export function Paper({ paper, w, h, strip = false }: { paper: 'blank' | 'lined' | 'grid'; w: number; h: number; strip?: boolean }): ReactNode {
  if (paper === 'blank') return null
  const step = w / 28
  const lines: ReactNode[] = []
  if (paper === 'lined') {
    for (let y = strip ? step : step * 3; y < h - (strip ? step / 2 : step); y += step) lines.push(<line key={`h${y}`} x1={0} x2={w} y1={y} y2={y} stroke="#B9CDE6" strokeWidth={0.8} />)
    if (!strip) lines.push(<line key="m" x1={step * 3} x2={step * 3} y1={0} y2={h} stroke="#E8A9A9" strokeWidth={0.8} />)
  } else {
    for (let y = step; y < h; y += step) lines.push(<line key={`h${y}`} x1={0} x2={w} y1={y} y2={y} stroke="#D3DCE6" strokeWidth={0.6} />)
    for (let x = step; x < w; x += step) lines.push(<line key={`v${x}`} x1={x} x2={x} y1={0} y2={h} stroke="#D3DCE6" strokeWidth={0.6} />)
  }
  return <>{lines}</>
}
