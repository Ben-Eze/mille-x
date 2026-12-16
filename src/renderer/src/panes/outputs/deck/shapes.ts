// P10.5.7–8 · Shapes and connectors on a slide: inline SVG inside a box, so they're crisp at any size and plain for
// Claude to edit. The look is in CSS variables on the box (--fill, --stroke, --sw); the drawing is made again from
// them whenever the box changes (it's drawn at the box's own size, so corners, strokes and arrowheads never stretch).
//
//   <div class="box shape text" data-shape="rect|round|ellipse|tri|callout" data-md … style="…;--fill:…;--stroke:…;--sw:4">
//     <svg class="mx-shape" …><path …></path></svg>  + the markdown text inside (P10.5.5)
//   </div>
//   <div class="box conn" data-shape="line|arrow" data-p="x1,y1 x2,y2" data-from="b12:e" data-to="b14:w"
//        data-route="straight|elbow" data-heads="none|end|start|both" style="…;--stroke:…;--sw:6"><svg …></svg></div>
//
// A connector's ends are kept in data-p (in its parent's px); an end with data-from / data-to sticks to that object's
// anchor (8 of them: corners and edge middles) and follows it when it moves. The box around a connector is only its
// bounds (clicks go to the line itself).
import { cx, cy, rotatePoint, type Rect } from './model'

export type ShapeKind = 'rect' | 'round' | 'ellipse' | 'tri' | 'callout'
export type LineKind = 'line' | 'arrow'
export type Tool = ShapeKind | LineKind
export type Dash = '' | 'dash' | 'dot'
export type Heads = 'none' | 'end' | 'start' | 'both'
export type Route = 'straight' | 'elbow'
export type Anchor = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'
/** Where a line's end is stuck on an object: an anchor, or a point pinned anywhere on it (fractions of its box, as
 *  if unturned: it keeps its place on the object as that moves, turns or changes size). */
export type EndAt = Anchor | Pt
export type Pt = [number, number]

export const SHAPE_KINDS: ShapeKind[] = ['rect', 'round', 'ellipse', 'tri', 'callout']
export const ANCHORS: Anchor[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
export const isLineTool = (t: Tool): t is LineKind => t === 'line' || t === 'arrow'

const n1 = (n: number): string => String(Math.round(n * 10) / 10)

export function dashArray(dash: Dash, sw: number): string {
  if (dash === 'dash') return `${n1(sw * 3)} ${n1(sw * 2)}`
  if (dash === 'dot') return `0 ${n1(sw * 2)}`
  return ''
}

/** The outline of a shape drawn in a w × h box, its stroke (sw wide) kept inside the box. */
export function shapeD(kind: ShapeKind, w: number, h: number, sw: number): string {
  const i = sw / 2
  const R = w - i
  const B = h - i
  if (kind === 'ellipse') {
    const rx = Math.max(0, w / 2 - i)
    const ry = Math.max(0, h / 2 - i)
    return `M${n1(i)} ${n1(h / 2)}A${n1(rx)} ${n1(ry)} 0 1 0 ${n1(R)} ${n1(h / 2)}A${n1(rx)} ${n1(ry)} 0 1 0 ${n1(i)} ${n1(h / 2)}Z`
  }
  if (kind === 'tri') return `M${n1(w / 2)} ${n1(i)}L${n1(R)} ${n1(B)}L${n1(i)} ${n1(B)}Z`
  if (kind === 'rect') return `M${n1(i)} ${n1(i)}H${n1(R)}V${n1(B)}H${n1(i)}Z`
  const body = kind === 'callout' ? h * 0.78 : B
  const r = Math.max(0, Math.min(kind === 'callout' ? 28 : 40, Math.min(w, body) / 5))
  const top = `M${n1(i + r)} ${n1(i)}H${n1(R - r)}A${n1(r)} ${n1(r)} 0 0 1 ${n1(R)} ${n1(i + r)}V${n1(body - r)}A${n1(r)} ${n1(r)} 0 0 1 ${n1(R - r)} ${n1(body)}`
  const tail = kind === 'callout' ? `H${n1(w * 0.36)}L${n1(w * 0.18)} ${n1(B)}L${n1(w * 0.22)} ${n1(body)}` : ''
  return `${top}${tail}H${n1(i + r)}A${n1(r)} ${n1(r)} 0 0 1 ${n1(i)} ${n1(body - r)}V${n1(i + r)}A${n1(r)} ${n1(r)} 0 0 1 ${n1(i + r)} ${n1(i)}Z`
}

const svgOpen = (w: number, h: number): string => `<svg class="mx-shape" viewBox="0 0 ${n1(Math.max(1, w))} ${n1(Math.max(1, h))}" width="${n1(Math.max(1, w))}" height="${n1(Math.max(1, h))}" aria-hidden="true">`

/** A shape's drawing. */
export function shapeSvg(kind: ShapeKind, w: number, h: number, sw: number, dash: Dash): string {
  const da = dashArray(dash, sw)
  return `${svgOpen(w, h)}<path d="${shapeD(kind, w, h, sw)}" stroke-width="${n1(sw)}"${da ? ` stroke-dasharray="${da}"` : ''} stroke-linejoin="round" stroke-linecap="round" style="fill:var(--fill, none);stroke:var(--stroke, none)"></path></svg>`
}

// ------------------------------------------------------------------------------------------------ connectors

const ADIR: Record<Anchor, Pt> = { nw: [-1, -1], n: [0, -1], ne: [1, -1], e: [1, 0], se: [1, 1], s: [0, 1], sw: [-1, 1], w: [-1, 0] }

/** An anchor of a box (turned `rot` degrees about its centre) and the way out of the box there. */
export function anchorPt(r: Rect, rot: number, a: Anchor): { p: Pt; d: Pt } {
  const [dx, dy] = ADIR[a]
  const x = cx(r) + (dx * r.w) / 2
  const y = cy(r) + (dy * r.h) / 2
  const p = rotatePoint(x, y, cx(r), cy(r), rot)
  const d = rotatePoint(dx, dy, 0, 0, rot)
  return { p: [p[0], p[1]], d: [d[0], d[1]] }
}
/** A stuck end's point, an anchor or a pinned one; a pinned one leaves by the edge it's nearest. */
export function endPt(r: Rect, rot: number, a: EndAt): { p: Pt; d: Pt } {
  if (typeof a === 'string') return anchorPt(r, rot, a)
  const x = r.l + a[0] * r.w
  const y = r.t + a[1] * r.h
  const p = rotatePoint(x, y, cx(r), cy(r), rot)
  const edges: [number, Pt][] = [[a[0] * r.w, [-1, 0]], [(1 - a[0]) * r.w, [1, 0]], [a[1] * r.h, [0, -1]], [(1 - a[1]) * r.h, [0, 1]]]
  const [, dir] = edges.reduce((m, e) => (e[0] < m[0] ? e : m))
  const d = rotatePoint(dir[0], dir[1], 0, 0, rot)
  return { p: [p[0], p[1]], d: [d[0], d[1]] }
}
/** A point on a box (turned `rot`) as the fractions a pinned end keeps (clamped to the box). */
export function pinOf(r: Rect, rot: number, p: Pt): Pt {
  const [x, y] = rotatePoint(p[0], p[1], cx(r), cy(r), -rot)
  const f = (v: number): number => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000
  return [f(r.w ? (x - r.l) / r.w : 0.5), f(r.h ? (y - r.t) / r.h : 0.5)]
}
export const anchorsOf = (r: Rect, rot: number): { a: Anchor; p: Pt }[] => ANCHORS.map((a) => ({ a, p: anchorPt(r, rot, a).p }))

/** The anchor nearest to p. */
export function nearestAnchor(r: Rect, rot: number, p: Pt): { a: Anchor; p: Pt; dist: number } {
  let best = { a: 'n' as Anchor, p: [0, 0] as Pt, dist: Infinity }
  for (const x of anchorsOf(r, rot)) {
    const dist = Math.hypot(x.p[0] - p[0], x.p[1] - p[1])
    if (dist < best.dist) best = { ...x, dist }
  }
  return best
}

/** Horizontal (true) or vertical way out, from a direction (or, with none, the way to the other end). */
const horiz = (d: Pt | undefined, a: Pt, b: Pt): boolean => {
  if (d && Math.abs(d[0]) !== Math.abs(d[1])) return Math.abs(d[0]) > Math.abs(d[1])
  return Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1])
}

/** The points a connector passes through: straight, or an elbow (one or two bends, leaving each end the way its
 *  anchor faces). */
export function route(a: Pt, b: Pt, how: Route, da?: Pt, db?: Pt): Pt[] {
  if (how === 'straight') return [a, b]
  const ha = horiz(da, a, b)
  const hb = db ? horiz(db, b, a) : ha
  let pts: Pt[]
  if (ha && hb) {
    const mx = (a[0] + b[0]) / 2
    pts = [a, [mx, a[1]], [mx, b[1]], b]
  } else if (!ha && !hb) {
    const my = (a[1] + b[1]) / 2
    pts = [a, [a[0], my], [b[0], my], b]
  } else if (ha) pts = [a, [b[0], a[1]], b]
  else pts = [a, [a[0], b[1]], b]
  // no zero-length legs, and no bend where the line goes straight on
  const kept = pts.filter((p, i) => i === 0 || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 0.5)
  return kept.filter((p, i) => {
    if (i === 0 || i === kept.length - 1) return true
    const [a0, b0] = [kept[i - 1], kept[i + 1]]
    return Math.abs((p[0] - a0[0]) * (b0[1] - a0[1]) - (p[1] - a0[1]) * (b0[0] - a0[0])) > 0.5
  })
}

export const headSize = (sw: number): number => Math.max(16, sw * 3.4)
/** How far round a connector its box reaches (the stroke and the heads, and room to click it). */
export const connPad = (sw: number): number => Math.ceil(Math.max(12, headSize(sw) * 0.6, sw))

/** The box around a connector's points. */
export function connBox(pts: Pt[], sw: number): Rect {
  const p = connPad(sw)
  const xs = pts.map((q) => q[0])
  const ys = pts.map((q) => q[1])
  const l = Math.min(...xs) - p
  const t = Math.min(...ys) - p
  return { l, t, w: Math.max(...xs) + p - l, h: Math.max(...ys) + p - t }
}

/** A connector's drawing, in its box (pts in the parent's px). The heads are drawn as triangles (no markers, so the
 *  colour is always the line's); a line ending in a head stops short of its tip. */
export function connSvg(pts: Pt[], box: Rect, sw: number, heads: Heads, dash: Dash): string {
  const rel = pts.map((p): Pt => [p[0] - box.l, p[1] - box.t])
  const L = headSize(sw)
  const head = (tip: Pt, from: Pt): { poly: string; back: Pt } | null => {
    const len = Math.hypot(tip[0] - from[0], tip[1] - from[1])
    if (len < 1) return null
    const ux = (tip[0] - from[0]) / len
    const uy = (tip[1] - from[1]) / len
    const bx = tip[0] - ux * L
    const by = tip[1] - uy * L
    const wv = L * 0.45
    const poly = `${n1(tip[0])},${n1(tip[1])} ${n1(bx - uy * wv)},${n1(by + ux * wv)} ${n1(bx + uy * wv)},${n1(by - ux * wv)}`
    const k = Math.min(L * 0.7, len)
    return { poly, back: [tip[0] - ux * k, tip[1] - uy * k] }
  }
  const line = rel.map((p) => [...p] as Pt)
  const polys: string[] = []
  const n = line.length
  if (n >= 2 && (heads === 'end' || heads === 'both')) {
    const h = head(rel[n - 1], rel[n - 2])
    if (h) {
      polys.push(h.poly)
      line[n - 1] = h.back
    }
  }
  if (n >= 2 && (heads === 'start' || heads === 'both')) {
    const h = head(rel[0], rel[1])
    if (h) {
      polys.push(h.poly)
      line[0] = h.back
    }
  }
  const d = line.map((p, i) => `${i ? 'L' : 'M'}${n1(p[0])} ${n1(p[1])}`).join('')
  const hitD = rel.map((p, i) => `${i ? 'L' : 'M'}${n1(p[0])} ${n1(p[1])}`).join('')
  const da = dashArray(dash, sw)
  return (
    `${svgOpen(box.w, box.h)}` +
    `<path class="mx-hit" d="${hitD}" stroke-width="${n1(Math.max(18, sw + 12))}" style="fill:none;stroke:transparent"></path>` +
    `<path d="${d}" stroke-width="${n1(sw)}"${da ? ` stroke-dasharray="${da}"` : ''} stroke-linejoin="round" stroke-linecap="${dash === 'dot' ? 'round' : 'butt'}" style="fill:none;stroke:var(--stroke, currentColor)"></path>` +
    polys.map((p) => `<polygon points="${p}" style="fill:var(--stroke, currentColor);stroke:none"></polygon>`).join('') +
    `</svg>`
  )
}

/** data-p ↔ points */
export const parsePts = (s: string | null): Pt[] | null => {
  const pts = (s ?? '').trim().split(/\s+/).map((x) => x.split(',').map(Number) as Pt)
  return pts.length === 2 && pts.every((p) => p.length === 2 && p.every(Number.isFinite)) ? pts : null
}
export const fmtPts = (pts: Pt[]): string => pts.map((p) => `${Math.round(p[0])},${Math.round(p[1])}`).join(' ')
/** data-from="b12:e" → its object and anchor */
/** `id:anchor` or `id:@fx,fy` (pinned). */
export const parseEnd = (s: string | null): { id: string; a: EndAt } | null => {
  const m = /^(.+):(nw|ne|se|sw|n|e|s|w)$/.exec(s ?? '')
  if (m) return { id: m[1], a: m[2] as Anchor }
  const p = /^(.+):@(-?[\d.]+),(-?[\d.]+)$/.exec(s ?? '')
  return p ? { id: p[1], a: [Number(p[2]), Number(p[3])] } : null
}
export const fmtEnd = (id: string, a: EndAt): string => (typeof a === 'string' ? `${id}:${a}` : `${id}:@${a[0]},${a[1]}`)

/** Points carried along when a connector's box is moved or scaled from `from` to `to` (both padded by `pad`). */
export function mapPts(pts: Pt[], from: Rect, to: Rect, pad: number): Pt[] {
  const fw = from.w - 2 * pad
  const fh = from.h - 2 * pad
  const tw = to.w - 2 * pad
  const th = to.h - 2 * pad
  return pts.map(([x, y]): Pt => [
    fw > 0.5 ? to.l + pad + ((x - from.l - pad) * tw) / fw : x + (to.l - from.l) + (to.w - from.w) / 2,
    fh > 0.5 ? to.t + pad + ((y - from.t - pad) * th) / fh : y + (to.t - from.t) + (to.h - from.h) / 2
  ])
}

/** The CSS every deck with shapes gets (<style id="mx-shape">). */
export const SHAPE_CSS = `section.slide .shape > svg.mx-shape, section.slide .conn > svg.mx-shape { position: absolute; left: 0; top: 0; width: 100%; height: 100%; overflow: visible; }
section.slide .shape > .mx-md { position: relative; }
section.slide .conn { pointer-events: none; }
section.slide .conn .mx-hit { pointer-events: stroke; }`

/** Adds the shapes' CSS to the deck's head; true when it was missing. */
export function ensureShapeHead(doc: Document): boolean {
  if (doc.getElementById('mx-shape')) return false
  const st = doc.createElement('style')
  st.id = 'mx-shape'
  st.textContent = `\n${SHAPE_CSS}\n`
  doc.head.appendChild(st)
  return true
}

/** Defaults for a new shape or line (the theme's colours). */
export const SHAPE_STYLE = '--fill:color-mix(in srgb, var(--accent) 14%, var(--bg, #fff));--stroke:var(--accent);--sw:4;text-align:center;justify-content:center;padding:24px'
export const LINE_STYLE = '--stroke:var(--fg, #1d2024);--sw:6'

/** Fills and outlines on offer (the first: none). */
export const FILLS = [
  { label: 'None', v: 'none' },
  { label: 'Tint', v: 'color-mix(in srgb, var(--accent) 14%, var(--bg, #fff))' },
  { label: 'Accent', v: 'var(--accent)' },
  { label: 'Grey', v: '#e5e7eb' },
  { label: 'Light blue', v: '#dbeafe' },
  { label: 'Light green', v: '#dcfce7' },
  { label: 'Light red', v: '#fee2e2' },
  { label: 'Light yellow', v: '#fef9c3' },
  { label: 'Blue', v: '#2563eb' },
  { label: 'Text', v: 'var(--fg)' },
  { label: 'White', v: '#ffffff' }
]
export const STROKES = [
  { label: 'None', v: 'none' },
  { label: 'Text', v: 'var(--fg)' },
  { label: 'Muted', v: 'var(--muted)' },
  { label: 'Accent', v: 'var(--accent)' },
  { label: 'Blue', v: '#2563eb' },
  { label: 'Green', v: '#15803d' },
  { label: 'Red', v: '#dc2626' },
  { label: 'White', v: '#ffffff' }
]
export const WIDTHS = [2, 4, 6, 8, 12]

// ------------------------------------------------------------------------------------------------ on the page

export const isShape = (el: Element | null | undefined): boolean => !!el && el.classList.contains('shape')
export const isConn = (el: Element | null | undefined): boolean => !!el && el.classList.contains('conn')
export const swOf = (el: HTMLElement): number => {
  const v = parseFloat(el.style.getPropertyValue('--sw'))
  return Number.isFinite(v) ? Math.max(0, v) : isConn(el) ? 6 : 4
}
export const dashOf = (el: Element): Dash => {
  const d = el.getAttribute('data-dash')
  return d === 'dash' || d === 'dot' ? d : ''
}
export const headsOf = (el: Element): Heads => {
  const h = el.getAttribute('data-heads')
  return h === 'none' || h === 'start' || h === 'both' ? h : h === 'end' ? 'end' : el.getAttribute('data-shape') === 'arrow' ? 'end' : 'none'
}
export const routeOf = (el: Element): Route => (el.getAttribute('data-route') === 'elbow' ? 'elbow' : 'straight')
export const kindOf = (el: Element): ShapeKind => {
  const k = el.getAttribute('data-shape') as ShapeKind
  return SHAPE_KINDS.includes(k) ? k : 'rect'
}

/** Puts `html` (an <svg class="mx-shape">) in the box, first; false when it was already there. */
function setSvg(el: HTMLElement, html: string): boolean {
  const old = el.querySelector(':scope > svg.mx-shape')
  if (old && old.outerHTML === html) return false
  const t = el.ownerDocument.createElement('template')
  t.innerHTML = html
  const svg = t.content.firstElementChild
  if (!svg) return false
  if (old) old.replaceWith(svg)
  else el.prepend(svg)
  return true
}

const sizeOf = (el: HTMLElement): { w: number; h: number } => ({ w: parseFloat(el.style.width) || 0, h: parseFloat(el.style.height) || 0 })

/** A shape drawn again at its box's size; true if anything changed. */
export function drawShape(el: HTMLElement): boolean {
  const { w, h } = sizeOf(el)
  return setSvg(el, shapeSvg(kindOf(el), w, h, swOf(el), dashOf(el)))
}

/** Where an object is, in the connector's parent's px, and its turn. */
export type Finder = (id: string) => { r: Rect; rot: number } | null

/** A connector laid out again: its stuck ends where their objects' anchors are now, its box and drawing to match.
 *  True if anything changed. */
export function layoutConn(el: HTMLElement, find: Finder): boolean {
  const before = `${el.getAttribute('style')}|${el.getAttribute('data-p')}`
  const sw = swOf(el)
  let ends = parsePts(el.getAttribute('data-p'))
  if (!ends) {
    // written by hand without data-p: across the middle of its box
    const l = parseFloat(el.style.left) || 0
    const t = parseFloat(el.style.top) || 0
    const { w, h } = sizeOf(el)
    ends = [[l, t + h / 2], [l + w, t + h / 2]]
  }
  const dirs: (Pt | undefined)[] = [undefined, undefined]
  ;(['data-from', 'data-to'] as const).forEach((attr, i) => {
    const e = parseEnd(el.getAttribute(attr))
    const t = e && find(e.id)
    if (!e || !t) return
    const ap = endPt(t.r, t.rot, e.a)
    ends![i] = ap.p
    dirs[i] = ap.d
  })
  ends = ends.map((p): Pt => [Math.round(p[0]), Math.round(p[1])])
  el.setAttribute('data-p', fmtPts(ends))
  const pts = route(ends[0], ends[1], routeOf(el), dirs[0], dirs[1])
  const b = connBox(pts, sw)
  const box = { l: Math.round(b.l), t: Math.round(b.t), w: Math.round(b.w), h: Math.round(b.h) }
  el.style.left = `${box.l}px`
  el.style.top = `${box.t}px`
  el.style.width = `${box.w}px`
  el.style.height = `${box.h}px`
  const drew = setSvg(el, connSvg(pts, box, sw, headsOf(el), dashOf(el)))
  return drew || before !== `${el.getAttribute('style')}|${el.getAttribute('data-p')}`
}

/** A new shape's or line's markup. */
export const shapeHtml = (kind: ShapeKind, id: string, r: Rect, mdHtml: (id: string, style: string) => string): string => {
  const style = `left:${Math.round(r.l)}px;top:${Math.round(r.t)}px;width:${Math.round(r.w)}px;height:${Math.round(r.h)}px;${SHAPE_STYLE}`
  return mdHtml(id, style).replace(/^<div class="box text"/, `<div class="box shape text" data-shape="${kind}"`)
}
export const connHtml = (kind: LineKind, id: string, a: Pt, b: Pt, from?: string): string =>
  `<div class="box conn" data-shape="${kind}" data-id="${id}" data-p="${fmtPts([a, b])}"${from ? ` data-from="${from}"` : ''} data-heads="${kind === 'arrow' ? 'end' : 'none'}" style="${LINE_STYLE}"></div>`
