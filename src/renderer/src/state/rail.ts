// L · the launcher's order and which panes it shows (Settings › Layout), per computer. A pane's key (Alt+0 … Alt+9,
// Alt+-) is its place in the rail: the default order gives the keys the panes always had. A hidden pane leaves the rail
// and the side columns and has no key; the palette still opens it, and if it's open it stays until closed.
import { create } from 'zustand'
import { META, PANES, type PaneMeta, type PaneType } from '@/panes/registry'

/** The keys, in rail order: the number row from 0, then the key after it. */
export const RAIL_KEYS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '-'] as const
export const DEFAULT_ORDER: PaneType[] = PANES.map((p) => p.type)
const KEY = 'millex.rail'

export interface RailPrefs {
  order: PaneType[]
  hidden: PaneType[]
}

/** Every pane once, in the saved order; panes added since are slotted in after the pane they follow by default. */
export function normaliseRail(p: Partial<RailPrefs> | null | undefined): RailPrefs {
  const known = new Set<PaneType>(DEFAULT_ORDER)
  const order = (p?.order ?? []).filter((t, i, a) => known.has(t) && a.indexOf(t) === i)
  for (const t of DEFAULT_ORDER) {
    if (order.includes(t)) continue
    const before = DEFAULT_ORDER.slice(0, DEFAULT_ORDER.indexOf(t)).reverse().find((x) => order.includes(x))
    order.splice(before ? order.indexOf(before) + 1 : 0, 0, t)
  }
  const hidden = (p?.hidden ?? []).filter((t, i, a) => known.has(t) && a.indexOf(t) === i)
  return { order, hidden }
}

function load(): RailPrefs {
  try {
    return normaliseRail(JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<RailPrefs> | null)
  } catch {
    return normaliseRail(null)
  }
}

export const useRail = create<RailPrefs>(() => load())

export function setRail(next: Partial<RailPrefs>): void {
  const v = normaliseRail({ ...useRail.getState(), ...next })
  useRail.setState(v)
  try {
    localStorage.setItem(KEY, JSON.stringify(v))
  } catch {
    /* not kept: this session only */
  }
}

export const resetRail = (): void => setRail({ order: DEFAULT_ORDER, hidden: [] })
export const isDefaultRail = (p: RailPrefs): boolean => !p.hidden.length && p.order.every((t, i) => t === DEFAULT_ORDER[i])

/** The panes the rail shows, in order. */
export const railPanes = (p: RailPrefs = useRail.getState()): PaneMeta[] => p.order.filter((t) => !p.hidden.includes(t)).map((t) => META[t])
export const isHidden = (t: PaneType): boolean => useRail.getState().hidden.includes(t)

/** Each shown pane's key by its place in the rail; hidden ones get none. */
export function railKeys(p: RailPrefs = useRail.getState()): Record<PaneType, string> {
  const shown = railPanes(p)
  return Object.fromEntries(p.order.map((t) => [t, RAIL_KEYS[shown.findIndex((m) => m.type === t)] ?? ''])) as Record<PaneType, string>
}

/** Write the keys onto the panes (META[t].key is what the rail, pane headers and commands show). */
export function applyRailKeys(p: RailPrefs = useRail.getState()): void {
  const keys = railKeys(p)
  for (const t of DEFAULT_ORDER) META[t].key = keys[t]
}
applyRailKeys()
