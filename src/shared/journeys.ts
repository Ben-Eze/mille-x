// P1.8 · Journeys: your reading by day, split into sessions wherever you were away from mille-X for long enough, each
// session a small tree of what you followed. Pure (unit-tested in tests/journeys.unit.mts); the Library draws it.
import type { ActivitySpan, TrailEvent } from './types'

/** A link made by a follow (as opposed to one guessed from what was in focus, before links-v2). */
export const isFollow = (e: Pick<TrailEvent, 'from' | 'how' | 'why'>): boolean => !!e.from && (e.how === 'cited' || e.how === 'search' || e.how === 'quoted' || e.how === 'picked' || (e.how === 'link' && !!e.why))

export interface Step {
  e: TrailEvent
  children: Step[]
  /** followed from something opened in an earlier session (shown as "continued") */
  continued: boolean
}

export interface Session {
  /** the first event's time: stable while the gap setting changes, so a name given to it sticks */
  id: string
  start: string
  end: string
  roots: Step[]
  /** distinct things opened */
  count: number
}

const ms = (iso: string): number => Date.parse(iso)

/** Longest stretch inside (a, b) not covered by any activity span (ms). With no spans at all it's b − a. */
export function idleBetween(a: number, b: number, spans: [number, number][]): number {
  let longest = 0
  let at = a
  for (const [s, e] of spans) {
    if (e <= at) continue
    if (s >= b) break
    if (s > at) longest = Math.max(longest, s - at)
    at = Math.max(at, e)
    if (at >= b) return longest
  }
  return Math.max(longest, b - at)
}

/** Activity spans as sorted, merged [start, end] ms pairs. */
export function mergeSpans(spans: ActivitySpan[]): [number, number][] {
  const list = spans.map(([s, e]) => [ms(s), ms(e)] as [number, number]).filter(([s, e]) => Number.isFinite(s) && Number.isFinite(e) && e >= s).sort((x, y) => x[0] - y[0])
  const out: [number, number][] = []
  for (const sp of list) {
    const last = out[out.length - 1]
    if (last && sp[0] <= last[1]) last[1] = Math.max(last[1], sp[1])
    else out.push([...sp])
  }
  return out
}

/** Sessions, newest first. `gapMin`: minutes away from mille-X that end one. */
export function sessions(trails: TrailEvent[], activity: ActivitySpan[], gapMin: number): Session[] {
  const events = trails.filter((e) => Number.isFinite(ms(e.t))).sort((a, b) => ms(a.t) - ms(b.t))
  const spans = mergeSpans(activity)
  const gap = Math.max(1, gapMin) * 60_000
  const groups: TrailEvent[][] = []
  for (const e of events) {
    const cur = groups[groups.length - 1]
    const prev = cur?.[cur.length - 1]
    if (!prev || idleBetween(ms(prev.t), ms(e.t), spans) >= gap) groups.push([e])
    else cur.push(e)
  }
  const seenBefore = new Set<string>()
  const out: Session[] = []
  for (const g of groups) {
    const steps = new Map<string, Step>()
    const roots: Step[] = []
    for (const e of g) {
      if (steps.has(e.item)) continue // opened again in the same session: shown once, where it first came in
      const step: Step = { e, children: [], continued: false }
      steps.set(e.item, step)
      const parent = e.from && isFollow(e) ? steps.get(e.from) : undefined
      if (parent) parent.children.push(step)
      else {
        step.continued = !!e.from && isFollow(e) && seenBefore.has(e.from)
        roots.push(step)
      }
    }
    for (const id of steps.keys()) seenBefore.add(id)
    out.push({ id: g[0].t, start: g[0].t, end: g[g.length - 1].t, roots, count: steps.size })
  }
  return out.reverse()
}

/** Calendar day of a session, for the day headings ("2026-12-04" in local time). */
export const dayKey = (iso: string): string => {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** links-v2: keep only the links that were follows; everything else loses its guessed `from`. */
export function dropGuessed(trails: TrailEvent[]): { trails: TrailEvent[]; dropped: number } {
  let dropped = 0
  const out = trails.map((e) => {
    if (!e.from || isFollow(e) || e.how === 'cited' || e.how === 'search') return e
    dropped++
    const { from: _f, why: _w, ...rest } = e
    return rest
  })
  return { trails: out, dropped }
}
