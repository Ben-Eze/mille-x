// UI state for the shell. Phase 1: everything is mock data held in memory (layouts and keymap persist in
// localStorage). Real persistence moves to files in the research root in Phase 4+ (docs/02 §0).
import { create } from 'zustand'
import { META, type PaneType } from '@/panes/registry'
import type { Clip } from '@shared/types'
import { api, useData } from './data'
import * as L from './layout'
import { action, log } from './logs'

export type OverlayId =
  | 'palette' | 'capture' | 'trail' | 'cheatsheet' | 'leader' | 'keymap' | 'layoutPicker' | 'devices' | 'settings'
  | 'projects' | 'newProject' | 'merge' | 'inbox' | 'firstRun' | 'saveLayout' | 'sendTo' | 'about' | 'newTicket'

export interface Overlay {
  id: OverlayId
  /** anchor rect for popovers */
  at?: { x: number; y: number; w?: number; h?: number }
  props?: Record<string, unknown>
}

export interface Toast {
  id: number
  text: string
  tone?: 'ok' | 'warn' | 'info'
}

export interface Hint {
  command: string
  keys: string
  text: string
}

export type SideMode = 'auto' | 'full' | 'chips' | 'strip' | 'hidden'

export interface SavedLayout {
  name: string
  layout: L.Layout
  focusMode: boolean
}

export interface PaneStates {
  map: { view: 'web' | 'tree' | 'list'; zoom: 'Themes' | 'Threads' | 'Items' | 'Detail'; detail: string | null; accepted: string[]; dismissed: string[]; focusTrail: boolean; pulse: string | null; region: string | null }
  library: { filter: string; sel: string | null; scope: 'project' | 'all'; downloadToast: boolean }
  browser: { group: number; tab: number; groupBy: 'Trail' | 'Type' | 'Site' | 'Manual'; tree: boolean; saved: string[] }
  /** side: the References / Notes panel (P4.5/P4.6) is shown; remembered across restarts */
  reader: { doc: string; gotoPage?: number; tab: 'refs' | 'notes'; side: boolean; status: 'Unread' | 'Reading' | 'Read' | 'Key'; hover: boolean; strip: 'pages' | 'outline' | 'highlights' | null; hlOutline: boolean }
  /** list: the notes list (P5.1) is shown; remembered across restarts */
  notes: { note: string; preview: boolean; kind: string; atMenu: boolean; list: boolean; trash?: boolean; trashSel?: string | null }
  code: { file: string; side: 'Projects' | 'Repos' | 'Snippets'; sel: [number, number] | null; out: boolean; mode?: 'vscode' | 'simple' }
  write: { citeMenu: boolean; synced: string; cited: string[] }
  claude: { tab: 'code' | 'web'; ctxOpen: boolean; chat: 0 | 1 | 2; term: 0 | 1 }
  bib: { style: 'BibTeX' | 'APA' | 'IEEE' | 'Harvard'; fixed: boolean }
  outputs: { sel: string; newMenu: boolean }
  /** P11: selected card, open detail, filter text, show every Done card */
  board: { sel: string | null; detail: string | null; filter: string; allDone: boolean }
}

export const DEFAULT_PANES: PaneStates = {
  map: { view: 'web', zoom: 'Items', detail: null, accepted: [], dismissed: [], focusTrail: false, pulse: null, region: null },
  library: { filter: 'All', sel: null, scope: 'project', downloadToast: true },
  browser: { group: 0, tab: 0, groupBy: 'Trail', tree: false, saved: [] },
  reader: { doc: '', tab: 'refs', side: true, status: 'Reading', hover: false, strip: null, hlOutline: false },
  notes: { note: 'toy', preview: true, kind: 'All', atMenu: false, list: true },
  code: { file: '', side: 'Projects', sel: null, out: false },
  write: { citeMenu: false, synced: 'synced 2 min ago', cited: ['lam2023graphcast', 'allen2025aardvark'] },
  claude: { tab: 'code', ctxOpen: false, chat: 2, term: 1 },
  bib: { style: 'BibTeX', fixed: false },
  outputs: { sel: 'deck', newMenu: false },
  board: { sel: null, detail: null, filter: '', allDone: false }
}

export const DEFAULT_LAYOUT: L.Layout = {
  focus: { preset: 'cutoutCorner', slots: ['map'], ratios: [1], rowRatio: 1, cutout: { pane: 'notes', corner: 'tr' }, active: 'map' },
  left: ['reader', 'library', 'bib'],
  right: ['browser', 'claude', 'code', 'outputs', 'write', 'board'],
  pinned: []
}

const SAVED_DEFAULTS: (SavedLayout | null)[] = [
  { name: 'Reading', focusMode: false, layout: { ...DEFAULT_LAYOUT, focus: { preset: 'halves', slots: ['reader', 'notes'], ratios: [1, 1], rowRatio: 1, cutout: null, active: 'reader' } } },
  { name: 'Coding', focusMode: false, layout: { ...DEFAULT_LAYOUT, focus: { preset: 'halves', slots: ['code', 'claude'], ratios: [1, 1], rowRatio: 1, cutout: null, active: 'code' } } },
  { name: 'Writing', focusMode: false, layout: { ...DEFAULT_LAYOUT, focus: { preset: 'halves', slots: ['write', 'bib'], ratios: [2, 1], rowRatio: 1, cutout: null, active: 'write' } } },
  { name: 'Mapping', focusMode: false, layout: DEFAULT_LAYOUT },
  null, null, null, null, null
]

function loadJson<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key)
    return v ? (JSON.parse(v) as T) : fallback
  } catch {
    return fallback
  }
}
const saveJson = (key: string, v: unknown): void => localStorage.setItem(key, JSON.stringify(v))

/** Rebuild a saved layout against the current column contents so every pane still appears exactly once. */
/** Layouts saved before the six presets (2/3 + 1/3, cutout strip) become halves. */
const migrateLayout = (l: L.Layout): L.Layout => ({ ...l, focus: L.migrateFocus(l.focus) })

function normaliseLayout(target: L.Layout): L.Layout {
  const focus = L.focusPanes(target.focus)
  const all: PaneType[] = ['map', 'library', 'browser', 'reader', 'notes', 'code', 'write', 'claude', 'bib', 'outputs', 'board']
  const left = target.left.filter((p) => !focus.includes(p))
  const right = target.right.filter((p) => !focus.includes(p) && !left.includes(p))
  for (const p of all) if (!focus.includes(p) && !left.includes(p) && !right.includes(p)) right.push(p)
  return { ...target, left, right }
}

export interface State {
  layout: L.Layout
  panes: PaneStates
  trailPos: number | null
  shelfOpen: boolean
  shelfFilter: string
  shelfQuery: string
  hoverClip: Clip | null
  overlay: Overlay | null
  toasts: Toast[]
  hint: Hint | null
  hiddenHints: string[]
  focusMode: boolean
  fmPill: number
  sideMode: SideMode
  savedLayouts: (SavedLayout | null)[]
  lastLayoutName: string
  badges: Partial<Record<PaneType, number>>
  devOpen: boolean
  specIds: boolean
  picking: boolean
  picked: { id: string; label: string }[]
  reportSnapshot: string | null
  dragging: { kind: 'pane'; pane: PaneType } | { kind: 'clip'; id: string } | null
  presenting: number | null
  /** P10.3: the web output being presented full screen */
  presentUrl: string | null
  scene: string | null
  keymap: Record<string, string>
  /** clips dropped into the open note (P5.2 mock) */

  // layout
  setLayout(l: L.Layout, note?: string): void
  openPane(t: PaneType, how?: 'focus' | 'beside'): void
  closePane(t: PaneType): void
  moveToColumn(t: PaneType, side: 'left' | 'right'): void
  dropClip(t: PaneType, clipId: string): void
  sendToSide(t?: PaneType | null): void
  setActive(t: PaneType): void
  preset(p: L.Preset): void
  snapTo(t: PaneType, zone: L.SnapZone): void
  /** ST.4 drag-and-drop picker: drop pane t into one rectangle of a preset tile */
  placeIn(t: PaneType, p: L.Preset, slot: L.DropSlot): void
  fillSlot(slot: number | 'cutout', t: PaneType): void
  cycle(dir: 1 | -1): void
  moveZone(dir: 1 | -1): void
  cutoutCorner(): void
  popOut(): void
  pin(t: PaneType): void
  setRatios(r: number[], row?: number): void
  saveLayout(slot: number, name: string): void
  applySaved(slot: number): void
  toggleFocusMode(): void
  setSideMode(m: SideMode): void

  // panes
  setPane<K extends keyof PaneStates>(t: K, patch: Partial<PaneStates[K]>): void

  // shell
  open(o: Overlay | OverlayId): void
  closeOverlay(): void
  toast(text: string, tone?: Toast['tone']): void
  dismissToast(id: number): void
  showHint(h: Hint): void
  hideHint(forever?: boolean): void
  addClip(c: Omit<Clip, 'id' | 'created'>): void
  togglePinClip(id: string): void
  removeClip(id: string): void
  setProject(id: string): void
  trailJump(i: number): void
  setKey(command: string, keys: string | null): void
  setDev(open: boolean): void
}

let toastId = 1

export const useStore = create<State>((set, get) => ({
  layout: migrateLayout(loadJson('millex.layout', DEFAULT_LAYOUT)),
  panes: {
    ...DEFAULT_PANES,
    reader: { ...DEFAULT_PANES.reader, side: loadJson('millex.readerSide', true) },
    notes: { ...DEFAULT_PANES.notes, list: loadJson('millex.notesList', true) }
  },
  trailPos: null,
  shelfOpen: false,
  shelfFilter: 'All',
  shelfQuery: '',
  hoverClip: null,
  overlay: null,
  toasts: [],
  hint: null,
  hiddenHints: loadJson('millex.hiddenHints', []),
  focusMode: false,
  fmPill: 0,
  sideMode: loadJson<SideMode>('millex.sideMode', 'auto'),
  savedLayouts: loadJson<(SavedLayout | null)[]>('millex.savedLayouts', SAVED_DEFAULTS).map((x) => (x ? { ...x, layout: migrateLayout(x.layout) } : x)),
  lastLayoutName: 'Mapping',
  badges: {},
  devOpen: false,
  specIds: false,
  picking: false,
  picked: [],
  reportSnapshot: null,
  dragging: null,
  presenting: null,
  presentUrl: null,
  scene: null,
  keymap: loadJson('millex.keymap', {}),

  setLayout: (layout, note) => {
    set({ layout })
    saveJson('millex.layout', layout)
    if (note) get().toast(note, 'warn')
  },
  openPane: (t, how = 'focus') => {
    const l = get().layout
    get().setLayout(how === 'beside' ? L.openBeside(l, t) : L.open(l, t))
    set((s) => ({ badges: { ...s.badges, [t]: 0 } }))
    action(META[t].spec, `open ${META[t].name}${how === 'beside' ? ' beside' : ''}`)
  },
  closePane: (t) => get().setLayout(L.close(get().layout, t)),
  moveToColumn: (t, side) => get().setLayout(L.moveToColumn(get().layout, t, side)),
  dropClip: (t, id) => {
    const c = useData.getState().data?.shelf.find((x) => x.id === id)
    if (!c) return
    // Panes listen for this and do the real thing (notes embed, terminal paste, …).
    window.dispatchEvent(new CustomEvent('millex:clip-drop', { detail: { pane: t, clip: c } }))
    const what: Partial<Record<PaneType, string>> = {
      notes: 'embedded in the note with a backlink to its source',
      claude: 'pasted into the Claude Code terminal',
      write: 'dropped into Overleaf as LaTeX',
      map: 'attached to the selected map node',
      reader: 'attached as a side note',
      board: 'turned into a Backlog ticket'
    }
    get().toast(`Clip ${what[t] ?? `dropped on ${META[t].name}`}`, 'ok')
    action('SH', `drop clip ${id} on ${t}`)
  },
  sendToSide: (t) => {
    const p = t ?? get().layout.focus.active
    if (p) get().setLayout(L.removeFromFocus(get().layout, p, 'left'))
  },
  setActive: (t) => {
    const l = get().layout
    if (l.focus.active !== t) set({ layout: { ...l, focus: { ...l.focus, active: t } } })
  },
  preset: (p) => {
    const r = L.applyPreset(get().layout, p)
    get().setLayout(r.layout, r.note)
    set({ lastLayoutName: L.presetInfo(p).name })
    action('ST.4', `layout ${p}`)
  },
  snapTo: (t, zone) => {
    const r = L.snap(get().layout, t, zone)
    get().setLayout(r.layout, r.note)
    action('ST.4', `snap ${t} → ${zone}`)
  },
  placeIn: (t, p, slot) => {
    const r = L.placeIn(get().layout, t, p, slot)
    get().setLayout(r.layout, r.note)
    set({ lastLayoutName: L.presetInfo(p).name })
    action('ST.4', `drop ${t} → ${p} ${slot}`)
  },
  fillSlot: (slot, t) => get().setLayout(L.fillSlot(get().layout, slot, t)),
  cycle: (dir) => get().setLayout(L.cycle(get().layout, dir)),
  moveZone: (dir) => get().setLayout(L.moveZone(get().layout, dir)),
  cutoutCorner: () => {
    const l = get().layout
    if (!l.focus.cutout) return get().preset('cutoutCorner')
    get().setLayout(L.cycleCutoutCorner(l))
  },
  popOut: () => {
    const l = get().layout
    const c = l.focus.cutout?.pane
    if (!c) return
    get().setLayout({ ...l, focus: { preset: 'halves', slots: [l.focus.slots[0], c], ratios: [1, 1], rowRatio: 1, cutout: null, active: c } })
  },
  pin: (t) => get().setLayout(L.togglePin(get().layout, t)),
  setRatios: (ratios, row) => {
    const l = get().layout
    set({ layout: { ...l, focus: { ...l.focus, ratios, rowRatio: row ?? l.focus.rowRatio } } })
  },
  saveLayout: (slot, name) => {
    const saved = [...get().savedLayouts]
    saved[slot] = { name, layout: get().layout, focusMode: get().focusMode }
    set({ savedLayouts: saved, lastLayoutName: name })
    saveJson('millex.savedLayouts', saved)
    get().toast(`Saved layout “${name}” · Ctrl+${slot + 1}`, 'ok')
  },
  applySaved: (slot) => {
    const s = get().savedLayouts[slot]
    if (!s) return get().toast(`No layout saved on Ctrl+${slot + 1} yet · Ctrl+Alt+S saves the current one`, 'info')
    get().setLayout(normaliseLayout(s.layout))
    set({ lastLayoutName: s.name })
    if (s.focusMode !== get().focusMode) get().toggleFocusMode()
    action('ST.4', `saved layout ${s.name}`)
  },
  toggleFocusMode: () => {
    const on = !get().focusMode
    set({ focusMode: on, fmPill: on ? Date.now() : 0 })
    // Screenshot runs keep the window size fixed.
    if (!new URLSearchParams(location.search).has('shots')) window.millex?.setFullScreen(on)
    action('FM', on ? 'enter focus mode' : 'exit focus mode')
  },
  setSideMode: (m) => {
    set({ sideMode: m })
    saveJson('millex.sideMode', m)
  },

  setPane: (t, patch) => {
    if (t === 'reader' && 'side' in patch) saveJson('millex.readerSide', (patch as Partial<PaneStates['reader']>).side)
    if (t === 'notes' && 'list' in patch) saveJson('millex.notesList', (patch as Partial<PaneStates['notes']>).list)
    set((s) => ({ panes: { ...s.panes, [t]: { ...s.panes[t], ...patch } } }))
  },

  open: (o) => {
    const ov = typeof o === 'string' ? { id: o } : o
    set({ overlay: ov })
    action('overlay', `open ${ov.id}`)
  },
  closeOverlay: () => set({ overlay: null }),
  toast: (text, tone = 'ok') => {
    const id = toastId++
    set((s) => ({ toasts: [...s.toasts.slice(-2), { id, text, tone }] }))
    setTimeout(() => get().dismissToast(id), 3600)
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  showHint: (h) => {
    if (get().hiddenHints.includes(h.command)) return
    set({ hint: h })
    setTimeout(() => {
      if (get().hint === h) set({ hint: null })
    }, 5000)
  },
  hideHint: (forever) => {
    const h = get().hint
    if (forever && h) {
      const hidden = [...get().hiddenHints, h.command]
      set({ hiddenHints: hidden })
      saveJson('millex.hiddenHints', hidden)
    }
    set({ hint: null })
  },
  addClip: (c) => {
    if (!window.millex) return
    api('shelf:add', { device: 'laptop', ...c }).then(() => log('info', 'SH', `clip added: ${c.tag} ${c.text.slice(0, 40)}`))
  },
  togglePinClip: (id) => {
    const c = useData.getState().data?.shelf.find((x) => x.id === id)
    if (c) api('shelf:update', id, { pinned: !c.pinned })
  },
  removeClip: (id) => void api('shelf:remove', id),
  setProject: (slug) => {
    set({ overlay: null })
    api('project:switch', slug).then(() => get().toast(`Switched project · panes show this project only`, 'info'))
  },
  trailJump: (i) => set({ trailPos: i }),
  setKey: (command, keys) => {
    const km = { ...get().keymap }
    if (keys === null) delete km[command]
    else km[command] = keys
    set({ keymap: km })
    saveJson('millex.keymap', km)
  },
  setDev: (open) => set({ devOpen: open, picking: false })
}))

export const activePane = (): PaneType | null => useStore.getState().layout.focus.active
