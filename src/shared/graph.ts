// D1.3 · Graph mode and the lasso, as plain geometry (unit-tested): nodes and edges, what a lasso catches, moving and
// duplicating a selection (edges follow their nodes), tidying a sketched graph, and keys for inserted pages.
// Positions are fractions of the page; `aspect` is the page's height / width (so distances can be measured fairly).
import type { AnnObject, InkStroke } from './types'

export type Node = Extract<AnnObject, { kind: 'node' }>
export type Edge = Extract<AnnObject, { kind: 'edge' }>
export type TextBox = Extract<AnnObject, { kind: 'text' }>
export type Picture = Extract<AnnObject, { kind: 'image' }>
export type Inserted = Extract<AnnObject, { kind: 'page' }>
type XY = [number, number]

export const newId = (): string => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`

/** Distance on the page, in page widths (y is scaled by the aspect so a circle stays a circle). */
export const dist = (a: XY, b: XY, aspect: number): number => Math.hypot(a[0] - b[0], (a[1] - b[1]) * aspect)

/** The node under a point (within its radius plus a finger's slack), nearest first. */
export function nodeAt(nodes: Node[], p: XY, aspect: number, slack = 0.012): Node | null {
  let best: Node | null = null
  let bd = Infinity
  for (const n of nodes) {
    const d = dist([n.x, n.y], p, aspect)
    if (d <= n.r + slack && d < bd) {
      best = n
      bd = d
    }
  }
  return best
}

/** Distance from point p to segment ab (page widths). */
export function segDist(p: XY, a: XY, b: XY, aspect: number): number {
  const [px, py, ax, ay, bx, by] = [p[0], p[1] * aspect, a[0], a[1] * aspect, b[0], b[1] * aspect]
  const dx = bx - ax
  const dy = by - ay
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

/** The edge under a point. */
export function edgeAt(edges: Edge[], nodes: Node[], p: XY, aspect: number, slack = 0.012): Edge | null {
  const by = new Map(nodes.map((n) => [n.id, n]))
  for (const e of edges) {
    const a = by.get(e.from)
    const b = by.get(e.to)
    if (a && b && segDist(p, [a.x, a.y], [b.x, b.y], aspect) < slack) return e
  }
  return null
}

/** Where an edge's line starts and ends: at the nodes' borders, not their centres (in page pixels w × h). */
export function edgeEnds(a: Node, b: Node, w: number, h: number): [number, number, number, number] | null {
  const [x1, y1, x2, y2] = [a.x * w, a.y * h, b.x * w, b.y * h]
  const len = Math.hypot(x2 - x1, y2 - y1)
  const r1 = a.r * w
  const r2 = b.r * w
  if (len <= r1 + r2) return null
  const [ux, uy] = [(x2 - x1) / len, (y2 - y1) / len]
  return [x1 + ux * r1, y1 + uy * r1, x2 - ux * r2, y2 - uy * r2]
}

/** Is p inside the polygon (fractions; a rectangle is a 4-point polygon)? */
export function inside(p: XY, poly: XY[]): boolean {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]
    const [xj, yj] = poly[j]
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi || 1e-12) + xi) c = !c
  }
  return c
}

export const rectPoly = (a: XY, b: XY): XY[] => [a, [b[0], a[1]], b, [a[0], b[1]]]

export interface Selection {
  strokes: string[]
  objects: string[]
}

/** What a lasso catches on one page: strokes mostly inside (over half their points), nodes and text boxes whose
 *  anchor is inside, and edges between two caught nodes. */
/** Whether segments ab and cd cross. */
function crosses(a: XY, b: XY, c: XY, d: XY): boolean {
  const o = (p: XY, q: XY, r: XY): number => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0
}
/**
 * D1.3 lasso: what's in the loop. `whole`: only what's entirely inside it; `touch`: anything the loop reaches at all
 * (a point inside, or the line crossing the loop).
 */
export function lassoSelect(poly: XY[], strokes: InkStroke[], objects: AnnObject[], mode: 'whole' | 'touch' = 'whole'): Selection {
  const ring = poly.map((p, i) => [p, poly[(i + 1) % poly.length]] as [XY, XY])
  const cutBy = (a: XY, b: XY): boolean => ring.some(([c, d]) => crosses(a, b, c, d))
  /** a line (points in order) */
  const hit = (pts: XY[]): boolean => {
    if (mode === 'whole') return pts.length > 0 && pts.every((p) => inside(p, poly)) && !pts.some((p, i) => i > 0 && cutBy(pts[i - 1], p))
    return pts.some((p) => inside(p, poly)) || pts.some((p, i) => i > 0 && cutBy(pts[i - 1], p))
  }
  const s = strokes.filter((st) => hit(st.points.map((p) => [p[0], p[1]] as XY))).map((st) => st.id)
  const byId = new Map(objects.map((o) => [o.id, o]))
  const nodeHit = (n: Node): boolean => (mode === 'whole' ? inside([n.x, n.y], poly) && ring.every(([a, b]) => segDist([n.x, n.y], a, b, 1) >= n.r) : inside([n.x, n.y], poly) || ring.some(([a, b]) => segDist([n.x, n.y], a, b, 1) < n.r))
  const nodes = new Set(objects.filter((o) => o.kind === 'node' && nodeHit(o as Node)).map((o) => o.id))
  const textHit = (t: TextBox | Picture): boolean => {
    const x1 = t.kind === 'image' ? t.x + t.w : t.x + t.size * Math.max(2, t.text.length * 0.55)
    const y1 = t.kind === 'image' ? t.y + t.h : t.y + t.size * 1.4
    const box: XY[] = [[t.x, t.y], [x1, t.y], [x1, y1], [t.x, y1], [t.x, t.y]]
    if (mode === 'whole') return hit(box)
    return hit(box) || poly.some((p) => p[0] >= t.x && p[0] <= x1 && p[1] >= t.y && p[1] <= y1)
  }
  const edgeHit = (e: Edge): boolean => {
    if (mode === 'whole') return nodes.has(e.from) && nodes.has(e.to)
    if (nodes.has(e.from) || nodes.has(e.to)) return true
    const a = byId.get(e.from) as Node | undefined
    const b = byId.get(e.to) as Node | undefined
    return !!a && !!b && hit([[a.x, a.y], [b.x, b.y]])
  }
  const o = objects
    .filter((x) => (x.kind === 'node' && nodes.has(x.id)) || ((x.kind === 'text' || x.kind === 'image') && textHit(x)) || (x.kind === 'edge' && edgeHit(x as Edge)))
    .map((x) => x.id)
  return { strokes: s, objects: o }
}

/** The bounds of a selection (fractions): [x0, y0, x1, y1], or null when empty. */
export function bounds(sel: Selection, strokes: InkStroke[], objects: AnnObject[]): [number, number, number, number] | null {
  const xs: number[] = []
  const ys: number[] = []
  for (const st of strokes) if (sel.strokes.includes(st.id)) for (const p of st.points) xs.push(p[0]), ys.push(p[1])
  for (const o of objects) {
    if (!sel.objects.includes(o.id)) continue
    if (o.kind === 'node') xs.push(o.x - o.r, o.x + o.r), ys.push(o.y - o.r, o.y + o.r)
    if (o.kind === 'text') xs.push(o.x, o.x + o.size * Math.max(2, o.text.length * 0.55)), ys.push(o.y, o.y + o.size * 1.4)
    if (o.kind === 'image') xs.push(o.x, o.x + o.w), ys.push(o.y, o.y + o.h)
  }
  if (!xs.length) return null
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

/** A selection moved by (dx, dy): new versions of the strokes and objects (edges follow their nodes by id). */
export function moved(sel: Selection, strokes: InkStroke[], objects: AnnObject[], dx: number, dy: number): { strokes: InkStroke[]; objects: AnnObject[] } {
  return {
    strokes: strokes.filter((s) => sel.strokes.includes(s.id)).map((s) => ({ ...s, points: s.points.map((p) => (p.length > 2 ? [p[0] + dx, p[1] + dy, p[2]!] : [p[0] + dx, p[1] + dy])) as InkStroke['points'] })),
    objects: objects.filter((o) => sel.objects.includes(o.id) && (o.kind === 'node' || o.kind === 'text' || o.kind === 'image')).map((o) => ({ ...o, x: (o as Node).x + dx, y: (o as Node).y + dy }) as AnnObject)
  }
}

/**
 * D1.3 Transform: an affine map in square page units (x as a share of the page's width, y × the page's aspect, so a
 * turn is a true turn): (x, y) → (a·x + c·y + e, b·x + d·y + f), as [a, b, c, d, e, f].
 */
export type Affine = [number, number, number, number, number, number]
export const IDENTITY: Affine = [1, 0, 0, 1, 0, 0]
/** Scaled by (sx, sy) about (cx, cy). */
export const scaleAbout = (sx: number, sy: number, cx: number, cy: number): Affine => [sx, 0, 0, sy, cx - sx * cx, cy - sy * cy]
/** Turned by `t` radians (clockwise on the page: y points down) about (cx, cy). */
export function turnAbout(t: number, cx: number, cy: number): Affine {
  const [c, s] = [Math.cos(t), Math.sin(t)]
  return [c, s, -s, c, cx - c * cx + s * cy, cy - s * cx - c * cy]
}
/** A point in square units through the map. */
export const mapXY = (m: Affine, x: number, y: number): XY => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
/** How much lengths grow (the square root of the area's growth): 1 for a turn or a mirror. */
export const growth = (m: Affine): number => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]))
/** An angle snapped to the nearest 45° when it's within `slack` of it. */
export function snap45(t: number, slack = (6 * Math.PI) / 180): number {
  const q = Math.round(t / (Math.PI / 4)) * (Math.PI / 4)
  return Math.abs(t - q) <= slack ? q : t
}

/** A selection through a transform (page fractions in, page fractions out; `aspect`: the page's height / width).
 *  `thick`: line widths, node sizes and text grow with it (as when scaling a picture); otherwise they stay. Text
 *  keeps reading left to right: its box's middle goes where the map takes it. */
export function transformed(sel: Selection, strokes: InkStroke[], objects: AnnObject[], m: Affine, aspect: number, thick: boolean): { strokes: InkStroke[]; objects: AnnObject[] } {
  const k = thick ? growth(m) : 1
  const map = (x: number, y: number): XY => {
    const [X, Y] = mapXY(m, x, y * aspect)
    return [X, Y / aspect]
  }
  const r4 = (v: number): number => Math.round(v * 1e5) / 1e5
  return {
    strokes: strokes
      .filter((s) => sel.strokes.includes(s.id))
      .map((s) => ({
        ...s,
        points: s.points.map((p) => {
          const [x, y] = map(p[0], p[1])
          return (p.length > 2 ? [r4(x), r4(y), p[2]!] : [r4(x), r4(y)]) as InkStroke['points'][number]
        }),
        ...(k !== 1 ? { width: Math.round((s.width ?? 1) * k * 1000) / 1000 } : {})
      })),
    objects: objects
      .filter((o) => sel.objects.includes(o.id))
      .map((o): AnnObject => {
        if (o.kind === 'node') {
          const [x, y] = map(o.x, o.y)
          return { ...o, x, y, r: o.r * k }
        }
        if (o.kind === 'text') {
          const w = o.size * Math.max(2, o.text.length * 0.55)
          const h = o.size * 1.4
          const [cx, cy] = map(o.x + w / 2, o.y + h / 2)
          return { ...o, size: o.size * k, x: cx - (w * k) / 2, y: cy - (h * k) / 2 }
        }
        // a picture keeps upright and in proportion, and always grows with the box
        if (o.kind === 'image') {
          const g = growth(m)
          const [cx, cy] = map(o.x + o.w / 2, o.y + o.h / 2)
          return { ...o, w: o.w * g, h: o.h * g, x: cx - (o.w * g) / 2, y: cy - (o.h * g) / 2 }
        }
        if (o.kind === 'edge') return k !== 1 ? { ...o, width: (o.width ?? 1) * k } : o
        return o
      })
  }
}

/** A copy of a selection, offset and on `page`, with new ids (copied edges join the copied nodes). */
export function duplicated(sel: Selection, strokes: InkStroke[], objects: AnnObject[], dx: number, dy: number, page?: number): { strokes: InkStroke[]; objects: AnnObject[] } {
  const ids = new Map<string, string>()
  const m = moved(sel, strokes, objects, dx, dy)
  const ss = m.strokes.map((s) => ({ ...s, id: newId(), page: page ?? s.page, created: new Date().toISOString() }))
  const nodesAndTexts = m.objects.map((o) => {
    const id = newId()
    ids.set(o.id, id)
    return { ...o, id, page: page ?? o.page } as AnnObject
  })
  const edges = objects
    .filter((o): o is Edge => o.kind === 'edge' && sel.objects.includes(o.id) && ids.has(o.from) && ids.has(o.to))
    .map((e) => ({ ...e, id: newId(), page: page ?? e.page, from: ids.get(e.from)!, to: ids.get(e.to)! }))
  return { strokes: ss, objects: [...nodesAndTexts, ...edges] }
}

/** D1.3 Tidy: the same graph, neater. Nodes take one size (the median), then a few rounds of a spring layout (edges
 *  pull to a common length, nodes push apart) start from where they are, so the picture keeps its shape and its
 *  connections; then it's scaled back into the area it occupied. */
export function tidy(nodes: Node[], edges: Edge[], aspect: number, rounds = 120): Node[] {
  if (nodes.length < 2) return nodes
  const r = [...nodes.map((n) => n.r)].sort((a, b) => a - b)[Math.floor(nodes.length / 2)]
  const P = nodes.map((n) => [n.x, n.y * aspect])
  const idx = new Map(nodes.map((n, i) => [n.id, i]))
  const E = edges.map((e) => [idx.get(e.from), idx.get(e.to)]).filter((x): x is [number, number] => x[0] !== undefined && x[1] !== undefined && x[0] !== x[1])
  const box = (q: number[][]): [number, number, number, number] => [Math.min(...q.map((p) => p[0])), Math.min(...q.map((p) => p[1])), Math.max(...q.map((p) => p[0])), Math.max(...q.map((p) => p[1]))]
  const [x0, y0, x1, y1] = box(P)
  const area = Math.max(1e-4, (x1 - x0) * (y1 - y0))
  const k = Math.max(r * 4, Math.sqrt(area / nodes.length)) // the ideal edge length
  for (let it = 0; it < rounds; it++) {
    const t = k * 0.1 * (1 - it / rounds) // the step shrinks as it settles
    const D = P.map(() => [0, 0])
    for (let i = 0; i < P.length; i++)
      for (let j = i + 1; j < P.length; j++) {
        const dx = P[i][0] - P[j][0]
        const dy = P[i][1] - P[j][1]
        const d = Math.max(1e-4, Math.hypot(dx, dy))
        const f = (k * k) / d
        D[i][0] += (dx / d) * f
        D[i][1] += (dy / d) * f
        D[j][0] -= (dx / d) * f
        D[j][1] -= (dy / d) * f
      }
    for (const [a, b] of E) {
      const dx = P[a][0] - P[b][0]
      const dy = P[a][1] - P[b][1]
      const d = Math.max(1e-4, Math.hypot(dx, dy))
      const f = (d * d) / k
      D[a][0] -= (dx / d) * f
      D[a][1] -= (dy / d) * f
      D[b][0] += (dx / d) * f
      D[b][1] += (dy / d) * f
    }
    for (let i = 0; i < P.length; i++) {
      const m = Math.hypot(D[i][0], D[i][1]) || 1
      P[i][0] += (D[i][0] / m) * Math.min(m, t)
      P[i][1] += (D[i][1] / m) * Math.min(m, t)
    }
  }
  // Back into the original area (keeping proportions), so it stays where it was drawn
  const [a0, b0, a1, b1] = box(P)
  const s = Math.min((x1 - x0 || k) / (a1 - a0 || 1), (y1 - y0 || k) / (b1 - b0 || 1))
  const cx = (x0 + x1) / 2
  const cy = (y0 + y1) / 2
  const ca = (a0 + a1) / 2
  const cb = (b0 + b1) / 2
  return nodes.map((n, i) => ({ ...n, r, x: cx + (P[i][0] - ca) * s, y: (cy + (P[i][1] - cb) * s) / aspect }))
}

/** A key for a page inserted after page key `after`, before the next page (inserted or the PDF's). */
export function insertKey(after: number, keys: number[]): number {
  const next = [...keys].filter((k) => k > after).sort((a, b) => a - b)[0] ?? Math.floor(after) + 1
  return Math.round(((after + next) / 2) * 1e6) / 1e6
}

/** All pages in reading order: the PDF's (1…n) and the inserted ones (by key). */
/** A strip set into a PDF page (split there), rather than a whole page between two. */
export const isStrip = (p: Inserted, numPages = Infinity): boolean => p.cut !== undefined && Math.floor(p.page) >= 1 && Math.floor(p.page) <= numPages

/** One thing on the iPad reader's scroll: a whole page (the PDF's or inserted), or a piece of a PDF page that strips
 *  split (`clip`: the part of it shown, top to bottom fractions), or a strip. */
export interface PagePiece {
  key: number
  inserted?: Inserted
  clip?: [number, number]
  /** which piece of its page (0 = the top) */
  piece?: number
}
/** Reading order with strips set into their pages: page 3 split at 40% → page 3 [0, 0.4], the strip, page 3
 *  [0.4, 1], then the pages inserted after page 3. */
export function pageLayout(numPages: number, inserted: Inserted[]): PagePiece[] {
  const strips = new Map<number, Inserted[]>()
  for (const p of inserted) if (isStrip(p, numPages)) strips.set(Math.floor(p.page), [...(strips.get(Math.floor(p.page)) ?? []), p])
  const out: PagePiece[] = []
  for (const { key, inserted: ins } of pageOrder(numPages, inserted.filter((p) => !isStrip(p, numPages)))) {
    const ss = ins ? [] : (strips.get(key) ?? []).sort((a, b) => a.cut! - b.cut!)
    if (!ss.length) {
      out.push(ins ? { key, inserted: ins } : { key })
      continue
    }
    let y0 = 0
    ss.forEach((s, i) => {
      out.push({ key, clip: [y0, s.cut!], piece: i }, { key: s.page, inserted: s })
      y0 = s.cut!
    })
    out.push({ key, clip: [y0, 1], piece: ss.length })
  }
  return out
}
/** Where a page goes: before or after `key` (after a PDF page means after its strips too), or a strip into PDF page
 *  `key` at height `cut`. Returns the new page's key. */
export function newPageKey(where: 'before' | 'after' | 'split', key: number, inserted: Inserted[], keys: number[], cut = 0): number {
  const sorted = [...keys].sort((a, b) => a - b)
  const strips = inserted.filter((p) => p.cut !== undefined && Math.floor(p.page) === key && Number.isInteger(key)).sort((a, b) => a.cut! - b.cut!)
  if (where === 'before') return insertKey([...sorted].reverse().find((k) => k < key) ?? 0, sorted)
  if (where === 'after') return insertKey(strips.length ? strips[strips.length - 1].page : key, sorted)
  const above = strips.filter((s) => s.cut! < cut)
  return insertKey(above.length ? above[above.length - 1].page : key, sorted)
}

export function pageOrder(numPages: number, inserted: Inserted[]): { key: number; inserted?: Inserted }[] {
  const out: { key: number; inserted?: Inserted }[] = Array.from({ length: numPages }, (_, i) => ({ key: i + 1 }))
  for (const p of inserted) out.push({ key: p.page, inserted: p })
  return out.sort((a, b) => a.key - b.key)
}

/** Graph sizes (D1.6): five stops for a node's radius (fraction of the page width) with its edges' width, together. */
export const GRAPH_SIZES: { r: number; w: number }[] = [
  { r: 0.004, w: 0.6 },
  { r: 0.0062, w: 0.85 },
  { r: 0.0085, w: 1.1 },
  { r: 0.0115, w: 1.45 },
  { r: 0.016, w: 1.9 }
]
/** The stop nearest a node's radius. */
export const sizeStop = (r: number): number => GRAPH_SIZES.reduce((best, s, i) => (Math.abs(s.r - r) < Math.abs(GRAPH_SIZES[best].r - r) ? i : best), 0)

/** A node's cluster: every node connected to it by edges (itself included). */
export function cluster(id: string, edges: Edge[]): Set<string> {
  const seen = new Set([id])
  const todo = [id]
  while (todo.length) {
    const n = todo.pop()!
    for (const e of edges) {
      const other = e.from === n ? e.to : e.to === n ? e.from : null
      if (other && !seen.has(other)) {
        seen.add(other)
        todo.push(other)
      }
    }
  }
  return seen
}
