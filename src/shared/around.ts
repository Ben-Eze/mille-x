// P1.7 · Around: one paper and what's next to it: what it cites, what cites it (from the reference lists of your PDFs),
// what you followed to and from it, your own links, and what's Missing (cited by several of your papers, not in the
// library). Pure and generic over the reference type (tests/around.unit.mts); the matching is passed in.
import { isFollow } from './journeys'
import type { TrailEvent, TrailHow, TrailWhy } from './types'

export interface Around<R> {
  cites: string[]
  citedBy: string[]
  /** you got to the focus from these (how and why) */
  cameFrom: Follow[]
  /** you went from the focus to these */
  wentTo: Follow[]
  /** links you drew yourself (map.json) */
  linked: string[]
  missing: Missing<R>[]
}

export interface Follow {
  id: string
  how: TrailHow
  why?: TrailWhy
}

export interface Missing<R> {
  ref: R
  /** how many of your papers cite it */
  count: number
  /** one of your papers that cites it (to open it from) */
  citedIn: string
}

export interface RefIndex<R> {
  /** reference lists, by the item whose PDF they're from */
  refsOf: Record<string, R[]>
  /** the library item a reference is, if it's in the library */
  match: (r: R) => string | undefined
  /** the same work cited in different styles gets the same key ('' = can't tell) */
  key: (r: R) => string
}

/** Every reference not in the library that at least `min` of your papers cite, most cited first. */
export function missingAll<R>(idx: RefIndex<R>, min: number, only?: Set<string>): Missing<R>[] {
  const counts = new Map<string, Missing<R>>()
  for (const [id, refs] of Object.entries(idx.refsOf)) {
    const seen = new Set<string>()
    for (const r of refs) {
      const k = idx.key(r)
      if (!k || seen.has(k) || idx.match(r)) continue
      seen.add(k)
      const cur = counts.get(k)
      counts.set(k, cur ? { ...cur, count: cur.count + 1 } : { ref: r, count: 1, citedIn: id })
    }
  }
  return [...counts.entries()].filter(([k, m]) => m.count >= min && (!only || only.has(k))).map(([, m]) => m).sort((a, b) => b.count - a.count)
}

export function around<R>(focus: string, idx: RefIndex<R>, trails: TrailEvent[], links: [string, string, string?][], min: number): Around<R> {
  const own = idx.refsOf[focus] ?? []
  const cites = [...new Set(own.map(idx.match).filter((x): x is string => !!x && x !== focus))]
  const citedBy = Object.entries(idx.refsOf)
    .filter(([id, refs]) => id !== focus && refs.some((r) => idx.match(r) === focus))
    .map(([id]) => id)
  const cameFrom = new Map<string, Follow>()
  const wentTo = new Map<string, Follow>()
  for (const e of trails) {
    if (!isFollow(e) || e.item === e.from) continue
    if (e.item === focus) cameFrom.set(e.from!, { id: e.from!, how: e.how, why: e.why })
    if (e.from === focus) wentTo.set(e.item, { id: e.item, how: e.how, why: e.why })
  }
  const linked = [...new Set(links.flatMap(([a, b]) => (a === focus ? [b] : b === focus ? [a] : [])))]
  const ownKeys = new Set(own.map(idx.key).filter(Boolean))
  const missing = ownKeys.size ? missingAll(idx, min, ownKeys) : []
  return {
    cites,
    citedBy,
    cameFrom: [...cameFrom.values()],
    wentTo: [...wentTo.values()],
    linked,
    missing
  }
}

/** "ref [31] · p. 7", "link · p. 21", "search “…”" for a chip or a Journeys step. */
export function whyLabel(how: string, why?: TrailWhy): string {
  const page = why?.page ? ` · p. ${why.page}` : ''
  if (how === 'cited') return `${why?.ref ? `ref ${why.ref}` : 'cited'}${page}`
  if (how === 'search') return why?.query ? `search “${why.query.length > 28 ? why.query.slice(0, 27) + '…' : why.query}”` : 'search'
  if (how === 'quoted') return `quoted${page}`
  if (how === 'picked') return 'linked by you'
  if (how === 'link') return `link${page}`
  return how
}
