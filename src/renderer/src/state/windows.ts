// ST.6 · renderer side of workspace windows (main side: src/main/windows.ts).
// The main window and every extra window run this. A window that wants a pane *claims* it (main asks the window that
// has it to hand it over, state included); panes arriving here are placed where they were dropped. Each window reports
// what it holds; the main window learns which panes are away (they leave its columns and show as "in window N").
import { create } from 'zustand'
import { useStore, type State } from './store'
import * as L from './layout'
import { api } from './data'
import { typeOf, type PaneId } from '@/panes/registry'

/** This window's workspace id, or null in the main window. */
export const WORKSPACE: string | null = new URLSearchParams(location.search).get('workspace')
export const isWorkspace = WORKSPACE !== null

export const useWindows = create<{ away: Record<PaneId, number>; n: number | null }>(() => ({ away: {}, n: null }))

type Mode = 'focus' | 'beside' | 'column' | 'place' | 'fill'
interface Place {
  preset?: L.Preset
  slot?: L.DropSlot
}
/** Where to put panes that are on their way here. */
const pending = new Map<PaneId, Place>()

/** Panes this window holds (focus area, plus the side columns in the main window). */
export function localPanes(s: State = useStore.getState()): PaneId[] {
  const l = s.layout
  return [...L.focusPanes(l.focus), ...(isWorkspace ? [] : [...l.left, ...l.right])]
}
export const isLocal = (id: PaneId): boolean => localPanes().includes(id)
/** A pane that lives in another window (main window: away; workspace: anything not here). */
export const isRemote = (id: PaneId): boolean => (isWorkspace ? !isLocal(id) : id in useWindows.getState().away)

/** Bring a pane into this window (from wherever it is). */
export function claim(id: PaneId, mode: Mode, place: Place = {}): void {
  if (!window.millex) return
  pending.set(id, place)
  window.millex.send('win:claim', { id, mode })
}

/** Open a new window holding this pane; `at` = where it was dropped outside mille-X. */
export async function undock(id: PaneId, at?: { x: number; y: number }): Promise<void> {
  const n = await api<number>('win:new', id, at)
  useStore.getState().toast(`Moved to window ${n}`, 'ok')
}

/** Workspace: send a pane back to the main window's side column. */
export function returnToMain(id: PaneId): void {
  const s = useStore.getState()
  const state = (s.panes as Record<PaneId, unknown>)[id]
  removeHere(id)
  window.millex?.send('win:handover', { id, state, to: 'main', mode: 'column' })
}

/** Take a pane out of this window's layout without closing it (it's moving elsewhere). */
function removeHere(id: PaneId): void {
  const s = useStore.getState()
  s.setLayout(L.close(s.layout, id))
}

/** After a pane drag ends: dropped outside every mille-X window → it gets a window of its own there. */
export async function afterPaneDrag(id: PaneId): Promise<void> {
  if (!window.millex || new URLSearchParams(location.search).has('shots')) return
  const r = await api<{ outside: boolean; at: { x: number; y: number } }>('win:dragOut')
  if (r.outside) await undock(id, r.at)
}

let reportTimer: ReturnType<typeof setTimeout> | null = null
function report(): void {
  if (reportTimer) clearTimeout(reportTimer)
  reportTimer = setTimeout(() => {
    const s = useStore.getState()
    const panes = localPanes(s)
    const states = isWorkspace ? Object.fromEntries(panes.map((id) => [id, (s.panes as Record<PaneId, unknown>)[id]])) : undefined
    window.millex?.send('win:report', { panes, layout: isWorkspace ? s.layout : undefined, states })
  }, 250)
}

export function installWindows(): void {
  if (!window.millex) return
  const m = window.millex

  // Another window wants one of our panes: hand it over with its state.
  m.on<{ id: PaneId; to: string; mode: Mode }>('win:give', ({ id, to, mode }) => {
    const state = (useStore.getState().panes as Record<PaneId, unknown>)[id]
    removeHere(id)
    m.send('win:handover', { id, state, to, mode })
  })

  // A pane arrives (or was already here): put it where it was asked for.
  m.on<{ id: PaneId; state?: unknown; mode: Mode }>('win:receive', ({ id, state, mode }) => {
    const s = useStore.getState()
    if (state !== undefined && state !== null) s.setCopy(id, state as Record<string, unknown>)
    const place = pending.get(id) ?? {}
    pending.delete(id)
    // Place it with the layout functions directly: the store actions would see a pane that isn't here yet and
    // claim it again.
    const l = s.layout
    let next: L.Layout
    if (mode === 'place' && place.preset !== undefined && place.slot !== undefined) next = L.placeIn(l, id, place.preset, place.slot).layout
    else if (mode === 'fill' && place.slot !== undefined) next = L.fillSlot(l, place.slot, id)
    else if (mode === 'column' && !isWorkspace) next = { ...l, right: [id, ...l.right.filter((x) => x !== id)] }
    else if (mode === 'beside' && L.focusPanes(l.focus).length) next = L.openBeside(l, id)
    else next = L.focusPanes(l.focus).length ? L.open(l, id) : { ...l, focus: { ...l.focus, preset: 'single', slots: [id], ratios: [1], cutout: null, active: id } }
    s.setLayout(next)
  })

  // State / focus addressed to one of our panes from another window.
  m.on<{ id: PaneId; patch: Record<string, unknown> }>('win:setPane', ({ id, patch }) => useStore.getState().setCopy(id, patch))
  m.on<PaneId>('win:focusPane', (id) => isLocal(id) && useStore.getState().openPane(id))

  if (isWorkspace) {
    // Start: restore a saved workspace, or claim the pane we were opened for.
    void api<{ n: number; claim: { id: PaneId; mode: Mode }[]; restore: { layout: L.Layout; states: Record<PaneId, unknown> } | null } | null>('win:init').then((init) => {
      if (!init) return
      useWindows.setState({ n: init.n })
      document.title = `mille-X · window ${init.n}`
      const s = useStore.getState()
      if (init.restore) {
        for (const [id, st] of Object.entries(init.restore.states)) if (st && id !== 'map') s.setCopy(id, st as Record<string, unknown>) // P2: no Map pane any more
        s.setLayout(L.withoutMapPane({ ...init.restore.layout, left: [], right: [], pinned: [] }))
      } else s.setLayout({ focus: { preset: 'single', slots: [null], ratios: [1], rowRatio: 1, cutout: null, active: null }, left: [], right: [], pinned: [] })
      for (const c of init.claim) claim(c.id, c.mode)
      useStore.subscribe((a, b) => (a.layout !== b.layout || a.panes !== b.panes) && report())
      report()
    })
  } else {
    m.on<Record<PaneId, number>>('win:away', (away) => useWindows.setState({ away }))
    useStore.subscribe((a, b) => a.layout !== b.layout && report())
    report()
  }
}

/** The type of a pane as words, for messages. */
export const awayLabel = (id: PaneId): string | null => {
  const n = useWindows.getState().away[id]
  return n ? `${typeOf(id)} in window ${n}` : null
}
