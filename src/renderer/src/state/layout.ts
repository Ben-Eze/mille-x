// ST.4 layout model: pure functions over the focus area + side columns. The store calls these; keeping them pure
// makes them easy to unit-test later (docs/02 §3).
import { META, typeOf, type PaneId } from '@/panes/registry'

export type Preset = 'single' | 'halves' | 'thirds' | 'grid' | 'bigStack' | 'cutoutCorner'
/** Presets that existed before the six below; saved and current layouts using them are migrated (migrateFocus). */
type LegacyPreset = 'twoThirds' | 'cutoutStrip'
export type Corner = 'tl' | 'tr' | 'bl' | 'br'

// The six layouts: the drag-and-drop picker shows one tile per preset, the layout page (Ctrl+Alt+L) one button each.
// 2/3 + 1/3 is halves with the divider moved; the old cutout strip is halves too.
export const PRESETS: { id: Preset; name: string; slots: number; cutout?: 'corner' }[] = [
  { id: 'single', name: 'Single', slots: 1 },
  { id: 'halves', name: 'Halves', slots: 2 },
  { id: 'thirds', name: 'Thirds', slots: 3 },
  { id: 'grid', name: '2×2', slots: 4 },
  { id: 'bigStack', name: 'Big + stack', slots: 3 },
  { id: 'cutoutCorner', name: 'Cutout corner', slots: 1, cutout: 'corner' }
]
export const presetInfo = (p: Preset) => PRESETS.find((x) => x.id === p)!

export interface Focus {
  preset: Preset
  slots: (PaneId | null)[]
  /** column ratios (or row ratios for the stack in bigStack) */
  ratios: number[]
  rowRatio: number
  cutout: { pane: PaneId | null; corner: Corner } | null
  active: PaneId | null
}

export interface Layout {
  focus: Focus
  left: PaneId[]
  right: PaneId[]
  pinned: PaneId[]
}

export const defaultRatios = (p: Preset): number[] =>
  p === 'bigStack' ? [2, 1] : p === 'halves' || p === 'grid' ? [1, 1] : p === 'thirds' ? [1, 1, 1] : [1]

/** Old presets → the six: 2/3 + 1/3 becomes halves with the same split; a cutout strip becomes halves (big | strip). */
export function migrateFocus(f: Focus): Focus {
  const p = f.preset as Preset | LegacyPreset
  if (p === 'twoThirds') return { ...f, preset: 'halves', ratios: f.ratios.length === 2 ? f.ratios : [2, 1] }
  if (p === 'cutoutStrip') {
    const slots = [f.slots[0] ?? null, f.cutout?.pane ?? null]
    return { preset: 'halves', slots, ratios: [7, 3], rowRatio: 1, cutout: null, active: f.active }
  }
  return PRESETS.some((x) => x.id === p) ? f : { ...f, preset: presetForCount(f.slots.length), ratios: defaultRatios(presetForCount(f.slots.length)) }
}

export const focusPanes = (f: Focus): PaneId[] =>
  [...f.slots, f.cutout?.pane ?? null].filter((p): p is PaneId => !!p)

const without = (list: PaneId[], t: PaneId | null): PaneId[] => list.filter((x) => x !== t)

function stripFromColumns(l: Layout, t: PaneId): Layout {
  return { ...l, left: without(l.left, t), right: without(l.right, t) }
}

/** Put a pane on top of a column, below any pinned panes. */
function pushSide(l: Layout, t: PaneId | null, side: 'left' | 'right'): Layout {
  if (!t) return l
  const s = stripFromColumns(l, t)
  const col = s[side]
  const pinnedCount = col.filter((p) => s.pinned.includes(p)).length
  const next = [...col]
  next.splice(s.pinned.includes(t) ? 0 : pinnedCount, 0, t)
  return { ...s, [side]: next }
}

export function presetForCount(n: number): Preset {
  return n <= 1 ? 'single' : n === 2 ? 'halves' : n === 3 ? 'thirds' : 'grid'
}

/** Rebuild the focus with the given panes, dropping empty slots (used after close / send to side). */
function compact(f: Focus, panes: PaneId[]): Focus {
  const keepPreset = presetInfo(f.preset).slots === panes.length && !presetInfo(f.preset).cutout
  const preset = keepPreset ? f.preset : presetForCount(panes.length)
  return {
    preset,
    slots: panes.length ? panes : [null],
    ratios: keepPreset ? f.ratios : defaultRatios(preset),
    rowRatio: 1,
    cutout: null,
    active: panes.includes(f.active as PaneId) ? f.active : panes[0] ?? null
  }
}

export function open(l: Layout, t: PaneId, from?: 'left' | 'right'): Layout {
  const f = l.focus
  if (focusPanes(f).includes(t)) return { ...l, focus: { ...f, active: t } }
  const cameFrom = from ?? (l.left.includes(t) ? 'left' : l.right.includes(t) ? 'right' : 'right')
  let next = stripFromColumns(l, t)
  if (f.cutout && f.active === f.cutout.pane) {
    const displaced = f.cutout.pane
    next = pushSide(next, displaced, cameFrom)
    if (META[typeOf(f.slots[0] ?? 'library')].native || !META[typeOf(t)].native) {
      return { ...next, focus: { ...f, cutout: { ...f.cutout, pane: t }, active: t } }
    }
  }
  const idx = Math.max(0, f.slots.indexOf(f.active))
  const empty = f.slots.indexOf(null)
  const slot = empty >= 0 ? empty : idx
  const displaced = f.slots[slot]
  const slots = [...f.slots]
  slots[slot] = t
  next = pushSide(next, displaced, cameFrom)
  let focus: Focus = { ...f, slots, active: t }
  // D5: a cutout over an embedded pane becomes an ordinary split.
  if (focus.cutout && slot === 0 && !META[typeOf(t)].native) {
    focus = { preset: 'halves', slots: [t, focus.cutout.pane], ratios: [1, 1], rowRatio: 1, cutout: null, active: t }
  }
  return { ...next, focus }
}

export function openBeside(l: Layout, t: PaneId): Layout {
  const f = l.focus
  const panes = focusPanes(f)
  if (panes.includes(t) && panes.length > 1) return { ...l, focus: { ...f, active: t } }
  const keep = f.active ?? panes[0]
  let next = stripFromColumns(l, t)
  for (const p of panes) if (p !== keep && p !== t) next = pushSide(next, p, 'right')
  if (!keep || keep === t) return open(l, t)
  return { ...next, focus: { preset: 'halves', slots: [keep, t], ratios: [1, 1], rowRatio: 1, cutout: null, active: t } }
}

export function removeFromFocus(l: Layout, t: PaneId, to: 'left' | 'right' | 'close'): Layout {
  const f = l.focus
  let focus: Focus
  if (f.cutout?.pane === t) {
    focus = { ...f, preset: 'single', cutout: null, ratios: [1], active: f.slots[0] }
  } else {
    const rest = focusPanes(f).filter((p) => p !== t)
    focus = compact(f, rest)
  }
  let next: Layout = { ...l, focus }
  if (to !== 'close') next = pushSide(next, t, to)
  // Never leave the focus empty if something is waiting in a column.
  if (!focusPanes(next.focus).length) {
    const candidate = next.right[0] ?? next.left[0]
    if (candidate) next = open(next, candidate)
  }
  return next
}

export function close(l: Layout, t: PaneId): Layout {
  if (focusPanes(l.focus).includes(t)) return removeFromFocus(l, t, 'close')
  return { ...stripFromColumns(l, t), pinned: without(l.pinned, t) }
}

export interface PresetResult {
  layout: Layout
  note?: string
}

export function applyPreset(l: Layout, p: Preset): PresetResult {
  const f = l.focus
  const info = presetInfo(p)
  const current = focusPanes(f)
  const first = f.active && current.includes(f.active) ? f.active : current[0] ?? null
  const ordered = first ? [first, ...current.filter((x) => x !== first)] : current
  let next: Layout = l
  if (info.cutout) {
    const big = ordered.find((x) => META[typeOf(x)].native) ?? null
    if (!big) {
      // D5: cutouts only over native panes; fall back to a split.
      const r = applyPreset(l, 'halves')
      return { layout: r.layout, note: `Cutouts work over native panes only; ${first ? META[typeOf(first)].name : 'this pane'} became a split instead.` }
    }
    const small = ordered.find((x) => x !== big) ?? null
    for (const x of ordered) if (x !== big && x !== small) next = pushSide(next, x, 'right')
    return {
      layout: {
        ...next,
        focus: { preset: p, slots: [big], ratios: [1], rowRatio: 1, cutout: { pane: small, corner: f.cutout?.corner ?? 'tr' }, active: small ?? big }
      }
    }
  }
  const slots: (PaneId | null)[] = ordered.slice(0, info.slots)
  for (const x of ordered.slice(info.slots)) next = pushSide(next, x, 'right')
  while (slots.length < info.slots) slots.push(null)
  return { layout: { ...next, focus: { preset: p, slots, ratios: defaultRatios(p), rowRatio: 1, cutout: null, active: first } } }
}

export function fillSlot(l: Layout, slot: number | 'cutout', t: PaneId): Layout {
  const f = l.focus
  let next = stripFromColumns(l, t)
  if (slot === 'cutout') {
    if (!f.cutout) return l
    next = pushSide(next, f.cutout.pane, 'right')
    return { ...next, focus: { ...f, cutout: { ...f.cutout, pane: t }, active: t } }
  }
  const slots = [...f.slots]
  next = pushSide(next, slots[slot], 'right')
  const existing = slots.indexOf(t)
  if (existing >= 0) slots[existing] = null
  slots[slot] = t
  return { ...next, focus: { ...f, slots, active: t } }
}

// ------------------------------------------------------------------------------------------------ drag-and-drop picker

/** A drop target in the picker: a slot of a preset, or the cutout corner. */
export type DropSlot = number | 'cutout'

/** Why a pane can't go there (shown as a red "no" sign), or null if it can. D5: a cutout only sits over a native pane. */
export function cantPlace(l: Layout, t: PaneId, p: Preset, slot: DropSlot): string | null {
  if (p !== 'cutoutCorner') return null
  const others = focusPanes(l.focus).filter((x) => x !== t)
  const active = l.focus.active && l.focus.active !== t ? l.focus.active : null
  if (slot === 'cutout') {
    const base = (active && l.focus.slots.includes(active) ? active : others[0]) ?? null
    return base && !META[typeOf(base)].native ? `${META[typeOf(base)].name} shows a web page or terminal, so nothing can sit over it` : null
  }
  return META[typeOf(t)].native ? null : `${META[typeOf(t)].name} shows a web page or terminal, so nothing can sit over it`
}

/**
 * Drop pane `t` into one rectangle of a preset tile. The other panes in focus keep their order and fill the
 * remaining rectangles (the active one first for a cutout); any that don't fit go to the right column.
 */
export function placeIn(l: Layout, t: PaneId, p: Preset, slot: DropSlot): PresetResult {
  const reason = cantPlace(l, t, p, slot)
  if (reason) return { layout: l, note: reason }
  const f = l.focus
  const others = [...f.slots, f.cutout?.pane ?? null].filter((x): x is PaneId => !!x && x !== t)
  let next = stripFromColumns(l, t)
  const info = presetInfo(p)
  const keepRatios = f.preset === p && !info.cutout
  if (info.cutout) {
    const active = f.active && f.active !== t ? f.active : null
    const pick = active && others.includes(active) ? active : others[0] ?? null
    const rest = others.filter((x) => x !== pick)
    for (const x of rest) next = pushSide(next, x, 'right')
    const [base, corner] = slot === 'cutout' ? [pick, t] : [t, pick]
    return { layout: { ...next, focus: { preset: p, slots: [base], ratios: [1], rowRatio: 1, cutout: { pane: corner, corner: f.cutout?.corner ?? 'tr' }, active: t } } }
  }
  const slots: (PaneId | null)[] = Array(info.slots).fill(null)
  slots[slot as number] = t
  const queue = [...others]
  for (let i = 0; i < slots.length; i++) if (!slots[i]) slots[i] = queue.shift() ?? null
  for (const x of queue) next = pushSide(next, x, 'right')
  return { layout: { ...next, focus: { preset: p, slots, ratios: keepRatios ? f.ratios : defaultRatios(p), rowRatio: keepRatios ? f.rowRatio : 1, cutout: null, active: t } } }
}

export type SnapZone = 'left' | 'right' | 'top' | 'center' | `slot-${number}`

/** Drop a pane on a snap zone (drag from a side column / header, or Ctrl+Alt+arrows). */
export function snap(l: Layout, t: PaneId, zone: SnapZone): PresetResult {
  const f = l.focus
  if (zone.startsWith('slot-')) return { layout: fillSlot(l, Number(zone.slice(5)), t) }
  const other = (f.active && f.active !== t ? f.active : focusPanes(f).find((x) => x !== t)) ?? null
  let next = stripFromColumns(l, t)
  for (const x of focusPanes(f)) if (x !== t && x !== other) next = pushSide(next, x, 'right')
  if (zone === 'top') {
    for (const x of focusPanes(f)) if (x !== t) next = pushSide(next, x, 'right')
    return { layout: { ...next, focus: { preset: 'single', slots: [t], ratios: [1], rowRatio: 1, cutout: null, active: t } } }
  }
  if (zone === 'center') {
    if (!other || !META[typeOf(other)].native) {
      const r = snap(l, t, 'right')
      return { layout: r.layout, note: 'Cutouts work over native panes only (Map, Reader, Notes, Library, Bibliography, Outputs), so this became a split.' }
    }
    return { layout: { ...next, focus: { preset: 'cutoutCorner', slots: [other], ratios: [1], rowRatio: 1, cutout: { pane: t, corner: 'tr' }, active: t } } }
  }
  const slots: (PaneId | null)[] = zone === 'left' ? [t, other] : [other, t]
  return { layout: { ...next, focus: { preset: 'halves', slots, ratios: [1, 1], rowRatio: 1, cutout: null, active: t } } }
}

/** Ctrl+← / Ctrl+→: carousel panes through the active focus slot. */
export function cycle(l: Layout, dir: 1 | -1): Layout {
  const f = l.focus
  const src: 'left' | 'right' = dir === 1 ? 'right' : 'left'
  const dst: 'left' | 'right' = dir === 1 ? 'left' : 'right'
  const incoming = l[src].find((p) => !l.pinned.includes(p)) ?? l[src][0]
  if (!incoming) return l
  const outgoing = f.active
  let next = stripFromColumns(l, incoming)
  if (f.cutout && f.active === f.cutout.pane) {
    next = { ...next, focus: { ...f, cutout: { ...f.cutout, pane: incoming }, active: incoming } }
  } else {
    const idx = Math.max(0, f.slots.indexOf(outgoing))
    const slots = [...f.slots]
    slots[idx] = incoming
    next = { ...next, focus: { ...f, slots, active: incoming } }
  }
  if (outgoing) next = pushSide(next, outgoing, dst)
  return next
}

/** Ctrl+Shift+← / →: move the active highlight between zones. */
export function moveZone(l: Layout, dir: 1 | -1): Layout {
  const panes = focusPanes(l.focus)
  if (panes.length < 2) return l
  const i = panes.indexOf(l.focus.active as PaneId)
  const j = (i + dir + panes.length) % panes.length
  return { ...l, focus: { ...l.focus, active: panes[j] } }
}

export function cycleCutoutCorner(l: Layout): Layout {
  const c = l.focus.cutout
  if (!c) return l
  const order: Corner[] = ['tr', 'br', 'bl', 'tl']
  return { ...l, focus: { ...l.focus, cutout: { ...c, corner: order[(order.indexOf(c.corner) + 1) % 4] } } }
}

export function togglePin(l: Layout, t: PaneId): Layout {
  const pinned = l.pinned.includes(t) ? without(l.pinned, t) : [...l.pinned, t]
  let next: Layout = { ...l, pinned }
  for (const side of ['left', 'right'] as const) {
    if (next[side].includes(t)) next = pushSide(next, t, side)
  }
  return next
}

/** Drag a pane onto a side column. */
export function moveToColumn(l: Layout, t: PaneId, side: 'left' | 'right'): Layout {
  if (focusPanes(l.focus).includes(t)) return removeFromFocus(l, t, side)
  return pushSide(l, t, side)
}

export const isOpen = (l: Layout, t: PaneId): boolean =>
  focusPanes(l.focus).includes(t) || l.left.includes(t) || l.right.includes(t)

/** P2: the Map pane became the Library's Web and Tree views. A layout saved with a Map shows the Library there. */
export function withoutMapPane(l: Layout): Layout {
  const all = [...l.focus.slots, l.focus.cutout?.pane, ...l.left, ...l.right, ...l.pinned]
  if (!all.includes('map')) return l
  const swap = (p: PaneId | null): PaneId | null => (p === 'map' ? 'library' : p)
  const slots = l.focus.slots.map(swap)
  const slotsOnce = slots.map((p, i) => (p === 'library' && slots.indexOf('library') !== i ? null : p))
  const cut = l.focus.cutout ? swap(l.focus.cutout.pane) : null
  const cutout = l.focus.cutout && cut && !slotsOnce.includes(cut) ? { ...l.focus.cutout, pane: cut } : null
  const inFocus = new Set([...slotsOnce, cutout?.pane].filter(Boolean))
  const col = (c: PaneId[]): PaneId[] => [...new Set(c.map((p) => swap(p)!))].filter((p) => !inFocus.has(p))
  const left = col(l.left)
  const right = col(l.right).filter((p) => !left.includes(p))
  return { ...l, focus: { ...l.focus, slots: slotsOnce, cutout: l.focus.cutout ? cutout : null, active: swap(l.focus.active) }, left, right, pinned: [...new Set(l.pinned.map((p) => swap(p)!))] }
}
