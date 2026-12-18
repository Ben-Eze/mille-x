// UI state for the shell. Phase 1: everything is mock data held in memory (layouts and keymap persist in
// localStorage). Real persistence moves to files in the research root in Phase 4+ (docs/02 §0).
import { create } from 'zustand'
import { META, canCopy, copySuffix, nextCopyId, typeOf, type PaneId, type PaneType } from '@/panes/registry'
import type { Clip } from '@shared/types'
import type { CalEvent } from '@shared/calendar'
import { api, useData } from './data'
import * as L from './layout'
import { action, log } from './logs'
import { claim, isLocal, isRemote, isWorkspace, returnToMain, useWindows } from './windows'
import { useRail } from './rail'

export type OverlayId =
  | 'palette' | 'capture' | 'clips' | 'cheatsheet' | 'leader' | 'keymap' | 'layoutPicker' | 'devices' | 'settings'
  | 'projects' | 'newProject' | 'merge' | 'inbox' | 'firstRun' | 'saveLayout' | 'sendTo' | 'about' | 'newTicket' | 'imgLatex' | 'trash'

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
  /** a link at its end, e.g. D32's "Recently deleted" after a delete */
  action?: { label: string; run: () => void }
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

/** P5.1 · Sort by: name, date created, last edited, or Custom (dragged) */
export type NoteSort = 'name' | 'created' | 'edited' | 'custom'
export type { NoteKind } from '@shared/noteFiles'
import type { NoteKind } from '@shared/noteFiles'

export interface PaneStates {
  /** P2 Library, with the map's views (P1): list (the table), tree (by "opened from") and web (the map canvas) */
  library: {
    filter: string
    sel: string | null
    scope: 'project' | 'all'
    downloadToast: boolean
    /** P1.1 · 'tree' is the old name of Journeys (read as 'journeys') */
    view: 'list' | 'journeys' | 'web' | 'tree'
    /** P1.7 / P1.2 · the Map's two views */
    lens: 'around' | 'everything'
    /** P1.7 · the paper Around is about; null = the one you're reading (follows the Reader) */
    focus: string | null
    /** P1.2 · themes folded to one line in Everything */
    closed: string[]
    detail: string | null
  }
  browser: { group: number; tab: number; groupBy: 'Trail' | 'Type' | 'Site' | 'Manual'; tree: boolean; saved: string[]; /** ST.5: the tab this copy shows (copies share one set of tabs) */ tabId?: string }
  /** side: the References / Notes panel (P4.5/P4.6) is shown; remembered across restarts */
  reader: { doc: string; gotoPage?: number; /** D1.7 · how far down gotoPage (0…1), to land on a place rather than a page top */ gotoAt?: number; /** P5.13 · a quoted passage to find on gotoPage (or anywhere), scroll to and flash */ gotoText?: string; tab: 'refs' | 'notes'; side: boolean; status: 'Unread' | 'Reading' | 'Read' | 'Key'; hover: boolean; strip: 'pages' | 'outline' | 'highlights' | null; hlOutline: boolean }
  /** list: the notes list (P5.1) is shown; remembered across restarts */
  /** P5.1: sort = the list's order (default last edited), rev = reversed, closed = folded folders, folder = where New
   *  note / New folder go ('' = the top); P5.16: kinds = the file types shown (none: all) */
  notes: { note: string; preview: boolean; kind: string; atMenu: boolean; list: boolean; trash?: boolean; trashSel?: string | null; sort?: NoteSort; rev?: boolean; closed?: string[]; folder?: string; kinds?: NoteKind[]; listW?: number }
  code: { file: string; side: 'Projects' | 'Repos' | 'Snippets'; sel: [number, number] | null; out: boolean; mode?: 'vscode' | 'simple' }
  write: { citeMenu: boolean; synced: string; cited: string[] }
  claude: { tab: 'code' | 'web'; ctxOpen: boolean; chat: 0 | 1 | 2; term: 0 | 1 }
  bib: { style: 'BibTeX' | 'APA' | 'IEEE' | 'Harvard'; fixed: boolean }
  /** deck: the deck open in the editor (P10.5) */
  /** P10.7: for = the projects a new presentation is linked to (else the current one); only = show the presentations of
   *  one project (none: all); sort = newest first or by name */
  outputs: { sel: string; newMenu: boolean; deck?: string | null; trash?: boolean; for?: string[]; only?: string | null; sort?: 'recent' | 'name' }
  /** P11: selected card, open detail, filter text, show every Done card */
  board: { sel: string | null; detail: string | null; filter: string; allDone: boolean }
  /** P12: view, how far from now it's scrolled (days for the week, months, weeks for the agenda), the history, the
   *  open entry, projects hidden ('' = no project) */
  calendar: { view: 'week' | 'month' | 'agenda'; offset: number; history: boolean; sel: string | null; hidden: string[]; /** the form: a draft or the event being changed, and the occurrence opened */ form?: { draft: Partial<CalEvent>; occ?: string } | null }
}

export const DEFAULT_PANES: PaneStates = {
  library: { filter: 'All', sel: null, scope: 'project', downloadToast: true, view: 'list', lens: 'around', focus: null, closed: [], detail: null },
  browser: { group: 0, tab: 0, groupBy: 'Trail', tree: false, saved: [] },
  reader: { doc: '', tab: 'refs', side: true, status: 'Reading', hover: false, strip: null, hlOutline: false },
  notes: { note: 'toy', preview: true, kind: 'All', atMenu: false, list: true },
  code: { file: '', side: 'Projects', sel: null, out: false },
  write: { citeMenu: false, synced: 'synced 2 min ago', cited: ['lam2023graphcast', 'allen2025aardvark'] },
  claude: { tab: 'code', ctxOpen: false, chat: 2, term: 1 },
  bib: { style: 'BibTeX', fixed: false },
  outputs: { sel: 'deck', newMenu: false },
  board: { sel: null, detail: null, filter: '', allDone: false },
  calendar: { view: 'week', offset: 0, history: false, sel: null, hidden: [] }
}

export const DEFAULT_LAYOUT: L.Layout = {
  focus: { preset: 'cutoutCorner', slots: ['library'], ratios: [1], rowRatio: 1, cutout: { pane: 'notes', corner: 'tr' }, active: 'library' },
  left: ['reader', 'bib'],
  right: ['browser', 'claude', 'code', 'outputs', 'write', 'board', 'calendar'],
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
const migrateLayout = (l: L.Layout): L.Layout => L.withoutMapPane({ ...l, focus: L.migrateFocus(l.focus) })

/** Every pane once: in focus, or in a side column (new ones on the right, in rail order). Panes hidden in Settings ›
 *  Layout aren't in the side columns (in focus they stay until closed). */
export function normaliseLayout(target: L.Layout): L.Layout {
  const focus = L.focusPanes(target.focus)
  const { order, hidden } = useRail.getState()
  const all: PaneType[] = order.filter((t) => !hidden.includes(t))
  const shown = (p: PaneId): boolean => !hidden.includes(typeOf(p))
  const left = target.left.filter((p) => !focus.includes(p) && shown(p))
  const right = target.right.filter((p) => !focus.includes(p) && !left.includes(p) && shown(p))
  const away = useWindows.getState().away
  for (const p of all) if (!focus.includes(p) && !left.includes(p) && !right.includes(p) && !(p in away)) right.push(p)
  return { ...target, left: left.filter((p) => !(p in away)), right: right.filter((p) => !(p in away)) }
}

/** Extra copies' pane state (ids with #), kept across restarts with the layout that shows them. */
const loadCopies = (): Record<PaneId, unknown> => loadJson<Record<PaneId, unknown>>('millex.copies', {})
function saveCopies(panes: Record<PaneId, unknown>, layout: L.Layout): void {
  if (isWorkspace) return // extra windows are saved by the main process (ST.6)
  const open = new Set([...L.focusPanes(layout.focus), ...layout.left, ...layout.right])
  saveJson('millex.copies', Object.fromEntries(Object.entries(panes).filter(([id]) => id.includes('#') && open.has(id))))
}

export interface State {
  layout: L.Layout
  /** pane state per copy: 'reader' for the first copy, 'reader#2' … for more (ST.5) */
  panes: PaneStates & Record<PaneId, unknown>
  /** the copy of each type you used last: where 'open a paper' etc. go when you're not looking at one */
  lastOf: Partial<Record<PaneType, PaneId>>
  hoverClip: Clip | null
  overlay: Overlay | null
  toasts: Toast[]
  hint: Hint | null
  hiddenHints: string[]
  focusMode: boolean
  fmPill: number
  sideMode: SideMode
  /** Settings › Look › Button labels: icons only (default) or icons and words */
  buttonLabels: 'icons' | 'words'
  savedLayouts: (SavedLayout | null)[]
  lastLayoutName: string
  badges: Partial<Record<PaneType, number>>
  devOpen: boolean
  specIds: boolean
  picking: boolean
  picked: { id: string; label: string }[]
  reportSnapshot: string | null
  dragging: { kind: 'pane'; pane: PaneId } | { kind: 'clip'; id: string } | null
  presenting: number | null
  /** P10.3: the web output being presented full screen */
  presentUrl: string | null
  scene: string | null
  keymap: Record<string, string>
  /** clips dropped into the open note (P5.2 mock) */

  // layout
  setLayout(l: L.Layout, note?: string): void
  /** a type ('reader') goes to its current copy; an id ('reader#2') to that copy */
  openPane(t: PaneId, how?: 'focus' | 'beside'): void
  /** ST.5: open another copy of a pane type (Map, Library, Bibliography, Board: just opens the one) */
  newCopy(t: PaneType, how?: 'focus' | 'beside', state?: Record<string, unknown>): PaneId
  closePane(t: PaneId): void
  moveToColumn(t: PaneId, side: 'left' | 'right'): void
  dropClip(t: PaneId, clipId: string): void
  sendToSide(t?: PaneId | null): void
  setActive(t: PaneId): void
  preset(p: L.Preset): void
  snapTo(t: PaneId, zone: L.SnapZone): void
  /** ST.4 drag-and-drop picker: drop pane t into one rectangle of a preset tile */
  placeIn(t: PaneId, p: L.Preset, slot: L.DropSlot): void
  fillSlot(slot: number | 'cutout', t: PaneId): void
  cycle(dir: 1 | -1): void
  moveZone(dir: 1 | -1): void
  cutoutCorner(): void
  popOut(): void
  pin(t: PaneId): void
  setRatios(r: number[], row?: number): void
  saveLayout(slot: number, name: string): void
  applySaved(slot: number): void
  toggleFocusMode(): void
  setSideMode(m: SideMode): void
  setButtonLabels(m: 'icons' | 'words'): void

  // panes
  /** set the state of a type's current copy (what commands and 'open a paper' use) */
  setPane<K extends keyof PaneStates>(t: K, patch: Partial<PaneStates[K]>): void
  /** set the state of one copy (what a pane uses for itself) */
  setCopy(id: PaneId, patch: Record<string, unknown>): void

  // shell
  open(o: Overlay | OverlayId): void
  closeOverlay(): void
  toast(text: string, tone?: Toast['tone'], action?: Toast['action']): void
  dismissToast(id: number): void
  showHint(h: Hint): void
  hideHint(forever?: boolean): void
  addClip(c: Omit<Clip, 'id' | 'created'>): void
  togglePinClip(id: string): void
  removeClip(id: string): void
  setProject(id: string): void
  setKey(command: string, keys: string | null): void
  setDev(open: boolean): void
}

let toastId = 1

export const useStore = create<State>((set, get) => ({
  // ST.6: an extra window starts empty (its panes arrive from main), never with the main window's saved layout.
  layout: isWorkspace
    ? { focus: { preset: 'single', slots: [null], ratios: [1], rowRatio: 1, cutout: null, active: null }, left: [], right: [], pinned: [] }
    : migrateLayout(loadJson('millex.layout', DEFAULT_LAYOUT)),
  panes: {
    ...DEFAULT_PANES,
    reader: { ...DEFAULT_PANES.reader, side: loadJson('millex.readerSide', true) },
    notes: { ...DEFAULT_PANES.notes, ...loadJson<Partial<PaneStates['notes']>>('millex.notesView', {}), list: loadJson('millex.notesList', true) },
    // P12: the view, the history ribbon and hidden projects are kept; where you'd scrolled to isn't
    calendar: ((c) => ({ ...c, history: false, view: c.view === 'month' || c.view === 'agenda' ? c.view : 'week' }))({ ...DEFAULT_PANES.calendar, ...loadJson<Partial<PaneStates['calendar']>>('millex.calendar', {}), offset: 0, sel: null }),
    ...(isWorkspace ? {} : loadCopies())
  } as State['panes'],
  lastOf: {},
  hoverClip: null,
  overlay: null,
  toasts: [],
  hint: null,
  hiddenHints: loadJson('millex.hiddenHints', []),
  focusMode: false,
  fmPill: 0,
  sideMode: loadJson<SideMode>('millex.sideMode', 'auto'),
  buttonLabels: loadJson<'icons' | 'words'>('millex.buttonLabels', 'icons'),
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
    if (note) get().toast(note, 'warn')
    if (!isWorkspace) return saveJson('millex.layout', layout)
    // ST.6: a workspace window has no side columns; panes pushed out of its focus go back to the main window.
    for (const id of [...layout.left, ...layout.right]) returnToMain(id)
  },
  openPane: (t, how = 'focus') => {
    const id = resolveCopy(t)
    // ST.6: in another window → the main window focuses it there; a workspace brings it here.
    if (isRemote(id)) {
      if (isWorkspace) claim(id, how)
      else window.millex?.send('win:focusPane', id)
      return
    }
    const l = get().layout
    get().setLayout(how === 'beside' ? L.openBeside(l, id) : L.open(l, id))
    set((s) => ({ badges: { ...s.badges, [typeOf(id)]: 0 }, lastOf: { ...s.lastOf, [typeOf(id)]: id } }))
    action(META[typeOf(id)].spec, `open ${id}${how === 'beside' ? ' beside' : ''}`)
  },
  newCopy: (t, how = 'beside', state) => {
    if (!canCopy(t)) {
      get().openPane(t, how)
      return t
    }
    const l = get().layout
    const id = nextCopyId(t, [...L.focusPanes(l.focus), ...l.left, ...l.right])
    set((s) => ({ panes: { ...s.panes, [id]: { ...structuredClone(DEFAULT_PANES[t]), ...(t === 'reader' || t === 'notes' ? { side: s.panes.reader.side, list: s.panes.notes.list } : {}), ...state } } }))
    get().openPane(id, how)
    saveCopies(get().panes, get().layout)
    return id
  },
  closePane: (t) => {
    // ST.6: closing a first copy in a workspace sends it back to the main window (it always has a home there).
    if (isWorkspace && !t.includes('#')) return returnToMain(t)
    get().setLayout(L.close(get().layout, t))
    if (t.includes('#')) {
      // An extra copy is gone for good once closed (with its terminal and web views); the first copy of each type
      // always stays in a column.
      const sfx = copySuffix(t)
      const kind = typeOf(t)
      if (kind === 'claude') {
        window.millex?.send('pty:kill', `claude-code${sfx}`)
        window.millex?.send('view:destroy', `claude-web${sfx}`)
      }
      if (kind === 'write') window.millex?.send('view:destroy', `overleaf${sfx}`)
      if (kind === 'code') window.millex?.send('view:destroy', `vscode${sfx}`)
      set((s) => {
        const panes = { ...s.panes } as Record<PaneId, unknown>
        delete panes[t]
        return { panes: panes as State['panes'] }
      })
      saveCopies(get().panes, get().layout)
    }
  },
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
      reader: 'attached as a side note',
      board: 'turned into a Backlog ticket'
    }
    get().toast(`Clip ${what[typeOf(t)] ?? `dropped on ${META[typeOf(t)].name}`}`, 'ok')
    action('SH', `drop clip ${id} on ${t}`)
  },
  sendToSide: (t) => {
    const p = t ?? get().layout.focus.active
    if (p && isWorkspace) return returnToMain(p)
    if (p) get().setLayout(L.removeFromFocus(get().layout, p, 'left'))
  },
  setActive: (t) => {
    const l = get().layout
    if (l.focus.active !== t) set((s) => ({ layout: { ...l, focus: { ...l.focus, active: t } }, lastOf: { ...s.lastOf, [typeOf(t)]: t } }))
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
    if (isWorkspace ? !isLocal(t) : isRemote(t)) return claim(t, 'place', { preset: p, slot }) // dropped here from another window
    const r = L.placeIn(get().layout, t, p, slot)
    get().setLayout(r.layout, r.note)
    set({ lastLayoutName: L.presetInfo(p).name })
    action('ST.4', `drop ${t} → ${p} ${slot}`)
  },
  fillSlot: (slot, t) => {
    if (isWorkspace ? !isLocal(t) : isRemote(t)) return claim(t, 'fill', { slot })
    get().setLayout(L.fillSlot(get().layout, slot, t))
  },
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
    if (isWorkspace) return get().toast('Saved layouts apply to the main window', 'info')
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
  setButtonLabels: (m) => {
    set({ buttonLabels: m })
    saveJson('millex.buttonLabels', m)
  },

  setPane: (t, patch) => {
    const id = resolveCopy(t)
    // ST.6: that copy lives in another window: change it there.
    if (isRemote(id)) return window.millex?.send('win:setPane', { id, patch })
    get().setCopy(id, patch)
  },
  setCopy: (id, patch) => {
    const t = typeOf(id)
    if (t === 'reader' && 'side' in patch) saveJson('millex.readerSide', (patch as Partial<PaneStates['reader']>).side)
    if (t === 'notes' && 'list' in patch) saveJson('millex.notesList', (patch as Partial<PaneStates['notes']>).list)
    if (t === 'notes' && ('sort' in patch || 'rev' in patch || 'closed' in patch || 'kinds' in patch || 'listW' in patch)) {
      const n = { ...(get().panes[id] as PaneStates['notes'] | undefined), ...(patch as Partial<PaneStates['notes']>) }
      saveJson('millex.notesView', { sort: n.sort, rev: n.rev, closed: n.closed, kinds: n.kinds, listW: n.listW })
    }
    set((s) => ({ panes: { ...s.panes, [id]: { ...((s.panes[id] as object | undefined) ?? structuredClone(DEFAULT_PANES[t])), ...patch } } }))
    if (id.includes('#')) saveCopies(get().panes, get().layout)
  },

  open: (o) => {
    const ov = typeof o === 'string' ? { id: o } : o
    set({ overlay: ov })
    action('overlay', `open ${ov.id}`)
  },
  closeOverlay: () => set({ overlay: null }),
  toast: (text, tone = 'ok', action) => {
    const id = toastId++
    set((s) => ({ toasts: [...s.toasts.slice(-2), { id, text, tone, action }] }))
    setTimeout(() => get().dismissToast(id), action ? 7000 : 3600)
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
  setKey: (command, keys) => {
    const km = { ...get().keymap }
    if (keys === null) delete km[command]
    else km[command] = keys
    set({ keymap: km })
    saveJson('millex.keymap', km)
  },
  setDev: (open) => set({ devOpen: open, picking: false })
}))

export const activePane = (): PaneId | null => useStore.getState().layout.focus.active
/** the type of the pane in focus ('reader' for 'reader#2') */
export const activeType = (): PaneType | null => {
  const a = activePane()
  return a ? typeOf(a) : null
}

/**
 * Which copy a type means right now (the "reuse" rule): the one in focus if you're looking at it, else the one you
 * used last (if it's still open), else the first copy. An id ('reader#2') means itself.
 */
export function resolveCopy(t: PaneId): PaneId {
  if (t.includes('#')) return t
  const s = useStore.getState()
  const type = t as PaneType
  const active = s.layout.focus.active
  if (active && typeOf(active) === type) return active
  const last = s.lastOf[type]
  const open = [...L.focusPanes(s.layout.focus), ...s.layout.left, ...s.layout.right, ...Object.keys(useWindows.getState().away)]
  if (last && open.includes(last)) return last
  const inFocus = L.focusPanes(s.layout.focus).find((x) => typeOf(x) === type)
  return inFocus ?? type
}

/** The terminal of the Claude copy you're using (reuse rule), for 'hand to Claude Code' actions. */
export const claudeTerminal = (): string => `claude-code${copySuffix(resolveCopy('claude'))}`
export const claudeWeb = (): string => `claude-web${copySuffix(resolveCopy('claude'))}`

/** A copy's state, typed. */
export const copyState = <K extends PaneType>(id: PaneId, t: K): PaneStates[K] => {
  const p = useStore.getState().panes as Record<PaneId, unknown>
  return (p[id] ?? (id === t ? p[t] : DEFAULT_PANES[t])) as PaneStates[K]
}
