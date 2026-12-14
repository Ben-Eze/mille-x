// P1.2 · The Web (the Library's graph view, "Everything"): what's on it and how the view zooms. Pure, so it's
// unit-tested (tests/web.unit.mts); panes/map/WebGraph.tsx lays it out (d3-force) and draws it.
import { isFollow } from './journeys'
import type { Item, ItemType, Status, TrailEvent } from './types'
import type { Missing, RefIndex } from './around'

export type NodeKind = 'paper' | 'video' | 'web' | 'code' | 'note' | 'missing'

export interface WebNode {
  id: string
  kind: NodeKind
  label: string
  status?: Status
  item?: Item
  /** how many of your papers cite it (bigger node) */
  citedBy: number
  /** Missing: the reference, how many cite it, one paper that does */
  miss?: Missing<unknown>
  /** P5.18 · a web address your notes link to that isn't in the library (a suggestion): the address */
  url?: string
}

export type EdgeKind = 'cites' | 'followed' | 'yours' | 'page' | 'note' | 'missing'

export interface WebEdge {
  a: string
  b: string
  kind: EdgeKind
}

export const kindOf = (t: ItemType): NodeKind => (t === 'video' ? 'video' : t === 'repo' || t === 'snippet' ? 'code' : t === 'web' ? 'web' : 'paper')

export interface WebInput<R> {
  items: Item[]
  idx: RefIndex<R>
  trails: TrailEvent[]
  /** map.json links you drew: [a, b, kind] */
  links: [string, string, string?][]
  /** cites: the items it links to (ids); links: the notes it links to (ids); parent: the page it's a sub-note of (P5.1) */
  notes: { id: string; title: string; cites: string[]; links?: string[]; parent?: string }[]
  missing: Missing<R>[]
  /** P5.18 · web addresses notes link to that aren't in the library: suggestions, hanging off those notes */
  linked?: { url: string; label: string; notes: string[] }[]
  label: (it: Item) => string
  missingLabel: (r: R) => string
}

/** Nodes and edges for the Web. One edge per pair, the most telling kind winning (yours > followed > cites). */
export function buildWeb<R>(w: WebInput<R>): { nodes: WebNode[]; edges: WebEdge[] } {
  const ids = new Set(w.items.map((i) => i.id))
  const citedBy = new Map<string, number>()
  const edges = new Map<string, WebEdge>()
  const rank: Record<EdgeKind, number> = { yours: 5, followed: 4, cites: 3, page: 2, note: 1, missing: 0 }
  const add = (a: string, b: string, kind: EdgeKind): void => {
    if (a === b) return
    const k = a < b ? `${a}|${b}` : `${b}|${a}`
    const cur = edges.get(k)
    if (!cur || rank[kind] > rank[cur.kind]) edges.set(k, { a, b, kind })
  }
  for (const [id, refs] of Object.entries(w.idx.refsOf)) {
    if (!ids.has(id)) continue
    const seen = new Set<string>()
    for (const r of refs) {
      const m = w.idx.match(r)
      if (!m || !ids.has(m) || seen.has(m)) continue
      seen.add(m)
      citedBy.set(m, (citedBy.get(m) ?? 0) + 1)
      add(id, m, 'cites')
    }
  }
  for (const e of w.trails) if (e.from && isFollow(e) && ids.has(e.from) && ids.has(e.item)) add(e.from, e.item, 'followed')
  for (const [a, b] of w.links) if ((ids.has(a) || a.startsWith('note:')) && (ids.has(b) || b.startsWith('note:'))) add(a, b, 'yours')
  const nodes: WebNode[] = w.items.map((it) => ({ id: it.id, kind: kindOf(it.type), label: w.label(it), status: it.status, item: it, citedBy: citedBy.get(it.id) ?? 0 }))
  for (const n of w.notes) {
    const cites = n.cites.filter((c) => ids.has(c))
    nodes.push({ id: n.id, kind: 'note', label: n.title, citedBy: 0 })
    for (const c of cites) add(n.id, c, 'note')
    for (const l of n.links ?? []) add(n.id, l, 'note')
    if (n.parent) add(n.parent, n.id, 'page')
  }
  w.missing.forEach((m, i) => {
    const id = `missing:${i}`
    nodes.push({ id, kind: 'missing', label: w.missingLabel(m.ref), citedBy: m.count, miss: m as Missing<unknown> })
    // to every paper of yours that cites it
    for (const [pid, refs] of Object.entries(w.idx.refsOf)) if (ids.has(pid) && refs.some((r) => w.idx.key(r) === w.idx.key(m.ref))) add(pid, id, 'missing')
  })
  for (const l of w.linked ?? []) {
    const id = `link:${urlKey(l.url)}`
    nodes.push({ id, kind: 'missing', label: l.label, citedBy: l.notes.length, url: l.url })
    for (const n of l.notes) add(n, id, 'missing')
  }
  // Only edges with both ends shown: a link of yours to a note that's been renamed or deleted, or to notes while
  // they're filtered out, would otherwise reach the layout, which stops on an edge to a node it doesn't have.
  const shown = new Set(nodes.map((n) => n.id))
  return { nodes, edges: [...edges.values()].filter((e) => shown.has(e.a) && shown.has(e.b)) }
}

/** What a note links to, as written in it: papers by citation key (@lam2023, [quote](cite:lam2023#page=4)), web
 *  pages by address (a link or a bare URL), other notes by title ([[Sparse obs]]; not [[l96.py]], a file's card). */
export function noteLinks(text: string): { keys: string[]; urls: string[]; titles: string[] } {
  const uniq = (a: string[]): string[] => [...new Set(a)]
  const keys = [...text.matchAll(/(?<![\w@])@([a-z][\w-]*\d{2,4}[\w-]*)/gi), ...text.matchAll(/\[@([a-z][\w:.-]*\w)[,\]]/gi), ...text.matchAll(/\]\(cite:([a-z][\w:.-]*\w)(?:#[^)]*)?\)/gi)].map((m) => m[1])
  const urls = [...text.matchAll(/https?:\/\/[^\s<>()[\]"'`]+(?:\([^\s<>()]*\)[^\s<>()[\]"'`]*)*/gi)].map((m) => m[0].replace(/[.,;:!?]+$/, ''))
  const titles = [...text.matchAll(/\[\[([^\]\n]{1,200})\]\]/g)].map((m) => m[1].split('|')[0].trim()).filter((t) => t && !/\.[a-z][a-z0-9]{0,5}$/i.test(t))
  return { keys: uniq(keys), urls: uniq(urls), titles: uniq(titles) }
}

/** P5.18 · the names notes give the addresses they link to ([name](url)), by address. */
export function linkNames(text: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const m of text.matchAll(/\[([^\]\n]{1,200})\]\((https?:\/\/[^\s)]+)\)/g)) if (!out.has(m[2])) out.set(m[2], m[1].trim())
  return out
}

/** A web address as the same page: no scheme, www., #part or trailing slash; case ignored. */
export const urlKey = (u: string): string =>
  u.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/#.*$/, '').replace(/\/+(\?|$)/, '$1')
// ------------------------------------------------------------------ the layout while dragging

interface Box {
  x?: number
  y?: number
  vx?: number
  vy?: number
  /** width; the height is shared */
  w: number
  fx?: number | null
}

/** Pushes apart two nodes (boxes w × h, centred) closer than `gap` to each other, along the way they overlap least
 *  (wide labels one above the other: up and down); one held in place (fx set: the one you drag, or a pin) doesn't
 *  move, the other takes the whole push. Nodes that aren't too close are left alone. A d3-force force body. */
export function pushApart(nodes: Box[], h: number, gap: number, strength = 0.5): void {
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i]
      const b = nodes[j]
      const fa = a.fx != null
      const fb = b.fx != null
      if (fa && fb) continue
      const dx = (b.x ?? 0) - (a.x ?? 0)
      const dy = (b.y ?? 0) - (a.y ?? 0)
      const ox = (a.w + b.w) / 2 + gap - Math.abs(dx)
      const oy = h + gap - Math.abs(dy)
      if (ox <= 0 || oy <= 0) continue
      const [sa, sb] = fa ? [0, 1] : fb ? [1, 0] : [0.5, 0.5]
      if (ox < oy) {
        const p = (dx < 0 ? -1 : 1) * ox * strength
        a.vx = (a.vx ?? 0) - p * sa
        b.vx = (b.vx ?? 0) + p * sb
      } else {
        const p = (dy < 0 || (dy === 0 && dx < 0) ? -1 : 1) * oy * strength
        a.vy = (a.vy ?? 0) - p * sa
        b.vy = (b.vy ?? 0) + p * sb
      }
    }
  }
}

// ------------------------------------------------------------------ the view (pan and zoom)

/** Screen = world × k + (x, y). */
export interface View {
  x: number
  y: number
  k: number
}

export const MIN_K = 0.15
export const MAX_K = 3

const clampK = (k: number): number => Math.min(MAX_K, Math.max(MIN_K, k))

/** Zoom by `factor`, keeping the world point under the screen point (px, py) where it is (the wheel, around the cursor). */
export function zoomAt(v: View, factor: number, px: number, py: number): View {
  const k = clampK(v.k * factor)
  const f = k / v.k
  return { k, x: px - (px - v.x) * f, y: py - (py - v.y) * f }
}

/** The view that shows every point with a margin, centred, never zoomed in past 1 (labels at their own size). */
export function fitView(pts: { x: number; y: number }[], w: number, h: number, pad = 60): View {
  if (!pts.length || w <= 0 || h <= 0) return { x: w / 2, y: h / 2, k: 1 }
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const p of pts) {
    x0 = Math.min(x0, p.x)
    y0 = Math.min(y0, p.y)
    x1 = Math.max(x1, p.x)
    y1 = Math.max(y1, p.y)
  }
  const k = clampK(Math.min(1, (w - 2 * pad) / Math.max(1, x1 - x0), (h - 2 * pad) / Math.max(1, y1 - y0)))
  return { k, x: w / 2 - ((x0 + x1) / 2) * k, y: h / 2 - ((y0 + y1) / 2) * k }
}

/** The view centred on a point at zoom k. */
export const centreOn = (p: { x: number; y: number }, w: number, h: number, k: number): View => ({ k: clampK(k), x: w / 2 - p.x * clampK(k), y: h / 2 - p.y * clampK(k) })

/** What a node shows at this zoom: the whole label, a short one, or just its icon (labels come back on hover). */
export function labelLevel(k: number): 'full' | 'short' | 'icon' {
  return k >= 0.75 ? 'full' : k >= 0.42 ? 'short' : 'icon'
}
