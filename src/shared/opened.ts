// P2.3 / P4.8 · Last opened. Opening an item stamps `opened` on its record (items\<id>.json, so it follows the item
// across projects and computers). Items opened before that existed fall back to the project's trail (trails.json),
// counting only events that were opens, not plain saves.
import type { Item, TrailEvent, TrailHow } from './types'

/** Trail events that mean "opened" (a capture or a phone share only saves the item). */
const OPENS: ReadonlySet<TrailHow> = new Set(['open', 'link', 'cited', 'search', 'start'])

/** When each item was last opened (ISO time), for those ever opened. */
export function openedTimes(items: Item[], trails: TrailEvent[] = []): Map<string, string> {
  const out = new Map<string, string>()
  for (const e of trails) if (OPENS.has(e.how) && e.t > (out.get(e.item) ?? '')) out.set(e.item, e.t)
  for (const it of items) if (it.opened && it.opened > (out.get(it.id) ?? '')) out.set(it.id, it.opened)
  return out
}

/** Most recently opened first; never opened at the bottom, newest added first among those. */
export function byLastOpened(times: Map<string, string>): (a: Item, b: Item) => number {
  return (a, b) => {
    const x = times.get(a.id) ?? ''
    const y = times.get(b.id) ?? ''
    if (x !== y) return x < y ? 1 : -1
    return a.added === b.added ? 0 : a.added < b.added ? 1 : -1
  }
}
