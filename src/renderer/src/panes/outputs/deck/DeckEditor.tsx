// P10.5 · Deck editor: a slide editor over a deck's index.html (see src/main/decks.ts for the format; docs/06-slides.md
// for the plan). The file is the source of truth and Claude Code edits it freely; this editor parses it, draws each
// slide in a shadow root (the deck's own CSS, isolated from mille-X) and edits it in place. Every change is written
// back (atomically, a version kept per burst, P10.5.14), and a change made outside reloads the editor.
//
// It feels like Figma: click / Shift+click / marquee / Ctrl+A select (P10.5.1), drag moves with red smart guides and
// equal gaps (P10.5.3, Ctrl: no snap, Shift: one axis, Alt-drag copies), 8 handles resize (images keep their shape,
// Shift frees it), the round handle turns, groups (double-click enters one), lock, align / distribute / order
// (P10.5.2), cut / copy / paste of objects and slides between decks and paste formatting (P10.5.4). Live images
// (P10.5.10) are checked and watched in the background and swapped in once a new version has loaded whole; a deleted
// file shows its last good copy with a ⚠. Keys are registered commands (control.ts, commands/defaults.ts).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent, type ReactNode } from 'react'
import { api, useData } from '@/state/data'
import { useStore } from '@/state/store'
import { copySuffix, type PaneId } from '@/panes/registry'
import * as L from '@/state/layout'
import { Menu } from '@/components/ui'
import { IconText } from '@/components/icons'
import { Icon, type IconName } from '@/components/iconSet'
import { openCtxMenu, type CtxItem } from '@/components/ContextMenu'
import { primaryKey } from '@/commands/registry'
import { keyLabel } from '@/commands/keys'
import { SlideView } from './SlideView'
import { Thumbs, type Thumb } from './Thumbs'
import { Overlay, type CropView, type OverlayBox } from './Overlay'
import { DeckHistory } from './history/DeckHistory'
import { goToSource, sourceOf, srcAttrs, type From } from './sources'
import { SourceButton, SourcePreview } from './SourcePreview'
import { FeedbackLink, PresentButtons, openFeedback } from './present/PresentMenu'
import { renameDeck } from '@/components/RenameItem'
import { openPlace, placeLabel, setSlidePlaces, slideOfHref } from '@/state/places'
import { TRAY_DRAG, Tray, useTray } from './Tray'
import { trayLabel as trayLabelOf, type TrayItem } from '@shared/tray'
import { deckClip, deckCtl, deckFlush, deckStyleClip, setDeckClip, setDeckEditing, setDeckHistOpen, setDeckMdEditing, setDeckStyleClip, type DeckAction } from './control'
import { TextEditor, type TextLook } from './TextEditor'
import { clipMd, droppedMd, hasCard, isCardMd } from './slideCards'
import { LAYOUTS, fmtDay, dayIso, nextLayout, snapKind, type LayoutId } from '@shared/deckWeekly'
import { applyLayout, isEmptyPh, layoutHtml, layoutOf, notesMdOf, numberSlides, setNotesMd } from './weekly'
import { Sorter } from './Sorter'
import { SpeakerNotes } from './SpeakerNotes'
import { ThemeMenu } from './ThemeMenu'
import { snapMd } from './snapshots'
import { LayoutGlyph, SnapMenu } from './weeklyParts'
import { ensureMdHead, fitScale, htmlToMd, isMdBox, mdBoxHtml, mdOf, reconcile, setFit, setMd } from './mdBox'
import { log } from '@/state/logs'
import { STYLE_PROPS, boxesIn, deckCss, displayHtml, ensureIds, freshIds, isGroup, isLocked, isText, newId, rectOf, remapConns, rotOfEl, serialize, setRect, setRot, slidesOf } from './dom'
import {
  FILLS, STROKES, WIDTHS, anchorsOf, connHtml, connPad, dashOf, drawShape, endPt, ensureShapeHead, fmtEnd, fmtPts, pinOf, headsOf, isConn, isLineTool, isShape, layoutConn, mapPts, nearestAnchor, parseEnd,
  parsePts, routeOf, shapeHtml, swOf, type Anchor, type Dash, type Finder, type Heads, type Pt, type ShapeKind, type Tool
} from './shapes'
import {
  H, W, align, bounds, cx, cy, distribute, dragAngle, groupRects, intersects, measure, resizeRect, rotatedBounds, scaleInto, snapMove, snapResize, snapResizeKeep, ungroupRect,
  type AlignKind, type Gap, type Guide, type Handle, type Rect
} from './model'
import './deck.css'

const IMG_EXT = /\.(png|jpe?g|gif|svg|webp|bmp)$/i

/** The Claude Code session (a Claude copy, ST.5) each deck asks: its own, so it never types into another chat. */
const deckClaude = new Map<string, PaneId>()

/** P10.5.10 · what's known of a live image's file, and what's shown for it. */
interface LiveInfo {
  exists?: boolean
  /** the version shown (a blob of the file as it was when it last loaded whole) */
  shown?: string
  mtime?: number
  loading?: number
}
/** A picture's own size (800 × 600 if it won't load). */
const naturalSize = (url: string): Promise<{ w: number; h: number }> =>
  new Promise((ok) => {
    const im = new Image()
    im.onload = () => ok({ w: im.naturalWidth || 800, h: im.naturalHeight || 600 })
    im.onerror = () => ok({ w: 800, h: 600 })
    im.src = url
  })

const liveSrcOf = (ref: string): string => {
  const [k, ...rest] = ref.split(':')
  return `/@live/${k}/${rest.join(':').split('/').map(encodeURIComponent).join('/')}`
}

type DragView = { guides: Guide[]; gaps: Gap[]; marquee?: Rect | null; label?: string | null; anchors?: Pt[]; hot?: Pt | null; pin?: boolean; hint?: { p: Pt; text: string } | null }
/** A line's end over the slide: what it sticks to (`id:anchor`, `id:@fx,fy`), where, the anchors shown */
type Attach = { stick: string | null; p: Pt | null; all: Pt[]; pinned: boolean; over: HTMLElement }
/** P10.5.8 · how near an anchor (screen px) a line's end must be to snap to it */
const SNAP_PX = 14
/** Ctrl+Z steps: the deck as it was, or tray items removed (P10.8) */
type Step = string | { tray: { item: TrayItem; at: number }[] }
/** what tray:place gives for an item */
interface Placed {
  img?: { src: string; live?: string }
  html?: string
  w: number
  h: number
  cls: string
  style?: string
}
/** P10.5.6 · the format bar's fonts and colours (the first of each: the deck's theme). */
const FONTS = [
  { label: 'Theme', v: '' },
  { label: 'Sans', v: "Inter, 'Segoe UI', system-ui, sans-serif" },
  { label: 'Serif', v: "Georgia, 'Times New Roman', serif" },
  { label: 'Mono', v: "'JetBrains Mono', Consolas, monospace" }
]
const COLOURS = [
  { label: 'Theme', v: '' },
  { label: 'Muted', v: 'var(--muted)' },
  { label: 'Accent', v: 'var(--accent)' },
  { label: 'Blue', v: '#2563eb' },
  { label: 'Green', v: '#15803d' },
  { label: 'Red', v: '#dc2626' },
  { label: 'Black', v: '#111111' },
  { label: 'White', v: '#ffffff' }
]
const next = <T,>(xs: T[], at: number): T => xs[(at + 1) % xs.length]
/** A value as the browser writes it back (#2563eb \u2192 rgb(37, 99, 235)), to compare with an element's style. */
const cssNorm = (prop: string, v: string): string => {
  const s = document.createElement('i').style
  s.setProperty(prop, v)
  return s.getPropertyValue(prop)
}
/** A new slide's title: a markdown box (P10.5.5). */
const titleBox = (text: string): string => mdBoxHtml(text, newId('b'), 'left:120px;top:90px;width:1680px;height:150px;font-size:64px;font-weight:700')
/** P10.5.11 · in the editor only: empty placeholders outlined (a picture's with a picture in it), hidden slides faint */
const EDIT_CSS = `section.slide .box[data-ph]:not(:has(.mx-md > *)):not(:has(img)) { outline: 3px dashed rgba(127, 127, 127, 0.5); outline-offset: -3px; }
section.slide .box[data-ph="pic"]:empty { background: rgba(127, 127, 127, 0.08) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23888' stroke-width='1.3'%3E%3Crect x='3.5' y='4.5' width='17' height='15' rx='2'/%3E%3Ccircle cx='9' cy='10' r='1.8'/%3E%3Cpath d='M4 17l5-4.5 4 3.5 3-2.5 4 3.5'/%3E%3C/svg%3E") center / 120px no-repeat; }`

// P10.5.7–9 · where things are for connectors (from the file's own styles, so it works on any slide, drawn or not)
/** An object's box on its slide (inside groups: their places added). */
const slideRect = (el: HTMLElement): Rect => {
  let r = rectOf(el)
  for (let p = el.parentElement; p && !p.matches('section.slide'); p = p.parentElement) {
    const pr = rectOf(p)
    r = { ...r, l: r.l + pr.l, t: r.t + pr.t }
  }
  return r
}
/** Where an object's parent starts on the slide (the slide: 0, 0). */
const parentAt = (el: HTMLElement): { l: number; t: number } => {
  const p = el.parentElement
  if (!p || p.matches('section.slide')) return { l: 0, t: 0 }
  const r = slideRect(p)
  return { l: r.l, t: r.t }
}
/** For a connector: the objects its ends stick to, in its parent's px. */
const finder = (c: HTMLElement): Finder => (id) => {
  const t = c.closest('section.slide')?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)
  if (!t || t === c || isConn(t)) return null
  const r = slideRect(t)
  const o = parentAt(c)
  return { r: { ...r, l: r.l - o.l, t: r.t - o.t }, rot: rotOfEl(t) }
}
/** New shapes' sizes (a click without dragging), and a line's length. */
const SHAPE_SIZE: Record<ShapeKind, [number, number]> = { rect: [480, 270], round: [480, 270], ellipse: [320, 320], tri: [360, 310], callout: [480, 300] }
const LINE_LEN = 480
const RADII = ['', '12px', '24px', '48px', '50%']
const BORDER_W = [0, 2, 4, 8]
const SHADOW = '0 12px 36px rgba(0, 0, 0, 0.28)'
const DASHES: Dash[] = ['', 'dash', 'dot']
const HEADS: Heads[] = ['none', 'end', 'start', 'both']
const SHAPE_MENU: [Tool, IconName, string][] = [
  ['rect', 'srect', 'Rectangle'], ['round', 'sround', 'Rounded rectangle'], ['ellipse', 'sellipse', 'Ellipse'], ['tri', 'stri', 'Triangle'],
  ['callout', 'scallout', 'Callout'], ['line', 'sline', 'Line'], ['arrow', 'sarrow', 'Arrow']
]
/** A line's look in a menu (dash or arrowheads). */
const lineSvg = (dash: Dash, heads: Heads = 'none'): ReactNode => (
  <svg width="30" height="12" viewBox="0 0 30 12" aria-hidden="true">
    <path d={`M${heads === 'start' || heads === 'both' ? 6 : 2} 6H${heads === 'end' || heads === 'both' ? 24 : 28}`} stroke="currentColor" strokeWidth="2" strokeDasharray={dash === 'dash' ? '5 3' : dash === 'dot' ? '0 4' : undefined} strokeLinecap={dash === 'dot' ? 'round' : 'butt'} fill="none" />
    {(heads === 'end' || heads === 'both') && <path d="M22 2l7 4-7 4z" fill="currentColor" />}
    {(heads === 'start' || heads === 'both') && <path d="M8 2L1 6l7 4z" fill="currentColor" />}
  </svg>
)

export function DeckEditor({ name, onClose }: { name: string; onClose: () => void }): ReactNode {
  const toast = useStore.getState().toast
  const doc = useRef<Document | null>(null)
  const [loc, setLoc] = useState<{ base: string; origin: string; dir: string } | null>(null)
  const locRef = useRef(loc)
  locRef.current = loc
  const [ver, setVer] = useState(0)
  const [cur, setCur] = useState(0)
  const [, setSelState] = useState<string[]>([])
  const selRef = useRef<string[]>([])
  const setSel = (s: string[]): void => {
    selRef.current = s
    setSelState(s)
  }
  /** the group being edited inside (double-click), else the slide */
  const [scope, setScope] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  /** P10.5.5 · the markdown box being edited (in the Notes editor laid over it), and what it holds now */
  const [mdEdit, setMdEdit] = useState<{ id: string; md: string; all?: boolean; caret?: number } | null>(null)
  const mdEditRef = useRef(mdEdit)
  mdEditRef.current = mdEdit
  const mdVal = useRef('')
  const [fontTick, setFontTick] = useState(0)
  /** P10.5.7–8 · the shape or line drawn by the next drag on the slide (R, O, L…) */
  const [tool, setTool] = useState<Tool | null>(null)
  /** P10.5.9 · the image being cropped: the whole picture and the part kept (in its scope's px) */
  const [crop, setCrop] = useState<{ id: string; full: Rect; c: Rect } | null>(null)
  const cropRef = useRef(crop)
  cropRef.current = crop
  const [drag, setDrag] = useState<DragView | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const [alt, setAlt] = useState(false)
  const [ask, setAsk] = useState('')
  const [dropHot, setDropHot] = useState(false)
  // P10.5.14 · the history open (commit: opened to commit, its message field focused)
  const [versions, setVersions] = useState<false | { commit: boolean }>(false)
  const histCtl = useRef<((a: DeckAction) => void) | null>(null)
  useEffect(() => {
    setDeckHistOpen(!!versions)
    return () => setDeckHistOpen(false)
  }, [versions])
  const [warnPop, setWarnPop] = useState<{ id: string; ref: string; x: number; y: number; found: string[] | null } | null>(null)
  const undo = useRef<Step[]>([])
  const redo = useRef<Step[]>([])
  const tray = useTray(name)
  // shown when asked for, or (never asked) when it has things in it and the editor is wide enough
  const [trayPref, setTrayPref] = useState<string | null>(() => localStorage.getItem('millex.deck.tray'))
  const [wide, setWide] = useState(true)
  const saveT = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** a change made outside arrived while dragging / typing: dealt with when that ends */
  const pendingReload = useRef(false)
  const busy = useRef(false)
  const mainRoot = useRef<ShadowRoot | null>(null)
  const stage = useRef<HTMLDivElement>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const rootEl = useRef<HTMLDivElement>(null)
  const thumbsEl = useRef<HTMLDivElement | null>(null)
  const [area, setArea] = useState({ w: 1000, h: 600 })
  const [narrow, setNarrow] = useState(false)
  const trayOpen = trayPref === 'on' || (trayPref === null && tray.length > 0 && wide)
  const live = useRef(new Map<string, LiveInfo>())
  const [liveTick, setLiveTick] = useState(0)
  // P10.5.11 · the slide sorter (its selection: slide ids; how many a row holds), speaker notes open, a section being named
  const [sorter, setSorter] = useState(false)
  const sorterRef = useRef(sorter)
  sorterRef.current = sorter
  const [sortSel, setSortSel] = useState<string[]>([])
  const sortCols = useRef(4)
  const sorterEl = useRef<HTMLDivElement | null>(null)
  const [notesOpen, setNotesOpen] = useState(() => localStorage.getItem('millex.deck.notes') === 'on')
  useEffect(() => localStorage.setItem('millex.deck.notes', notesOpen ? 'on' : 'off'), [notesOpen])
  const notesDirty = useRef(false)
  const [secEdit, setSecEdit] = useState<string | null>(null)
  const pasteN = useRef<{ key: string; n: number }>({ key: '', n: 0 })

  // ---------------------------------------------------------------- load / save / reload
  const load = useCallback(async (keep = false) => {
    const r = await api<{ html: string; base: string; origin: string; dir: string }>('deck:read', name)
    const d = new DOMParser().parseFromString(r.html, 'text/html')
    let fixed = ensureIds(d)
    // P10.5.5 · markdown boxes changed outside (Claude edits the source): rendered again; only their HTML changed: kept
    // as HTML boxes (and logged)
    const mds = [...d.querySelectorAll<HTMLElement>('[data-md]')]
    for (const b of mds) {
      const how = reconcile(b)
      if (how === 'plain') log('info', 'deck', `${name}: box ${b.getAttribute('data-id')} had its HTML changed outside but not its markdown, so it is kept as an HTML box`)
      if (how !== 'ok') fixed = true
    }
    if (mds.length) {
      if (ensureMdHead(d)) fixed = true
      await api('deck:ensureKatex', name)
    }
    // P10.5.7–8 · shapes drawn again from their boxes and connectors stuck to where their objects are now (Claude may
    // have moved or restyled them); written back only if that changed anything
    const shapes = [...d.querySelectorAll<HTMLElement>('.shape, .conn')]
    if (shapes.length && ensureShapeHead(d)) fixed = true
    for (const sh of shapes.filter((x) => !isConn(x))) if (drawShape(sh)) fixed = true
    for (const sh of shapes.filter(isConn)) if (layoutConn(sh, finder(sh))) fixed = true
    // P10.5.11 · slide numbers for the footer
    if (numberSlides(d)) fixed = true
    doc.current = d
    setLoc({ base: r.base, origin: r.origin, dir: r.dir })
    if (!keep) {
      setCur(0)
      setSel([])
      setScope(null)
      undo.current = []
      redo.current = []
    } else {
      // keep the selection where its things still exist
      setSel(selRef.current.filter((id) => d.querySelector(`[data-id="${id}"]`)))
    }
    setVer((v) => v + 1)
    if (fixed) void api('deck:write', name, serialize(d))
  }, [name])

  const write = (o?: { snapshot?: boolean }): Promise<unknown> => (doc.current ? api('deck:write', name, serialize(doc.current), o) : Promise.resolve())
  const flush = (): void => {
    if (!saveT.current) return
    clearTimeout(saveT.current)
    saveT.current = null
    void write()
  }
  const save = (): void => {
    if (saveT.current) clearTimeout(saveT.current)
    saveT.current = setTimeout(() => {
      saveT.current = null
      void write()
    }, 350)
  }

  /** A change made outside (Claude, VS Code, OneDrive): reload, unless edits here aren't saved yet — then theirs is
   *  kept as a version and ours written (P10.5.14: nothing lost either way). */
  const outsideChange = async (): Promise<void> => {
    if (busy.current) {
      pendingReload.current = true
      return
    }
    if (saveT.current) {
      clearTimeout(saveT.current)
      saveT.current = null
      await api('deck:keepOutside', name)
      await write()
      toast('Changed outside while you were editing: kept yours · theirs is in History', 'info')
      return
    }
    await load(true)
    toast('Deck changed on disk (Claude?) · reloaded', 'info')
  }
  const outsideRef = useRef(outsideChange)
  outsideRef.current = outsideChange
  /** After a drag or an edit: a change made outside meanwhile is dealt with now. */
  const settle = (): void => {
    busy.current = false
    if (pendingReload.current) {
      pendingReload.current = false
      void outsideRef.current()
    }
  }

  useEffect(() => {
    void load()
    void api('deck:watch', name)
    const off = window.millex?.on<string>('deck:changed', (n) => n === name && void outsideRef.current())
    // main sends [deck, {ref: state}] as one value (the preload passes on only the first argument)
    const offLive = window.millex?.on<[string, Record<string, { exists: boolean; mtime: number }>]>('deck:live', ([n, st]) => {
      if (n === name) onLiveRef.current(st)
    })
    return () => {
      off?.()
      offLive?.()
      void api('deck:watch', null)
      void api('deck:liveWatch', null, [])
      // closed while typing in a markdown box: what was typed is kept
      const me = mdEditRef.current
      const mel = me && doc.current?.querySelector<HTMLElement>(`[data-id="${me.id}"]`)
      if (mel && mdVal.current.trim() && mdVal.current !== mdOf(mel)) {
        setMd(mel, mdVal.current)
        if (saveT.current) clearTimeout(saveT.current)
        saveT.current = null
        void api('deck:write', name, serialize(doc.current!))
      }
      setDeckMdEditing(false)
      if (saveT.current) {
        clearTimeout(saveT.current)
        if (doc.current) void api('deck:write', name, serialize(doc.current))
      }
      // P10.5.14: an autosave on close (after the last write), if it changed
      void api('deck:closed', name)
      for (const i of live.current.values()) if (i.shown?.startsWith('blob:')) URL.revokeObjectURL(i.shown)
      live.current.clear()
      setDeckEditing(false)
      deckCtl.active = null
    }
  }, [name])

  /** Call before a change: remembers the current state for Ctrl+Z. */
  const checkpoint = (): void => {
    if (!doc.current) return
    undo.current.push(serialize(doc.current))
    if (undo.current.length > 100) undo.current.shift()
    redo.current = []
  }
  const changed = (): void => {
    if (doc.current) numberSlides(doc.current)
    setVer((v) => v + 1)
    save()
  }
  const restore = (html: string): void => {
    const d = new DOMParser().parseFromString(html, 'text/html')
    ensureIds(d)
    doc.current = d
    setSel([])
    setScope(null)
    setCur((c) => Math.min(c, Math.max(0, slidesOf(d).length - 1)))
    changed()
  }
  const undoOnce = (): void => {
    const step = undo.current.pop()
    if (step && typeof step !== 'string') {
      for (const r of step.tray) void api('tray:put', name, r.item, r.at)
      redo.current.push(step)
      return
    }
    if (step && doc.current) {
      redo.current.push(serialize(doc.current))
      restore(step)
    }
  }
  const redoOnce = (): void => {
    const step = redo.current.pop()
    if (step && typeof step !== 'string') {
      for (const r of step.tray) void api('tray:remove', name, r.item.id)
      undo.current.push(step)
      return
    }
    if (step && doc.current) {
      undo.current.push(serialize(doc.current))
      restore(step)
    }
  }
  const refocus = (): void => void setTimeout(() => wrap.current?.focus(), 0)

  // ---------------------------------------------------------------- derived
  const slides = useMemo(() => (doc.current ? slidesOf(doc.current) : []), [ver])
  const slide = slides[Math.min(cur, slides.length - 1)]
  const css = useMemo(() => (doc.current && loc ? deckCss(doc.current, loc.base) : ''), [ver, loc])
  const elOf = (id: string | null): HTMLElement | null => (id && slide ? slide.querySelector<HTMLElement>(`[data-id="${id}"]`) : null)
  const drawnOf = (id: string | null): HTMLElement | null => (id ? mainRoot.current?.querySelector<HTMLElement>(`[data-id="${id}"]`) ?? null : null)
  const scopeEl = (): HTMLElement | null => (scope ? elOf(scope) : null) ?? slide ?? null
  /** Where the scope's own coordinates start on the slide (a group's top-left; the slide: 0, 0). */
  const scopeAt = (): { l: number; t: number } => {
    const g = scope ? elOf(scope) : null
    if (!g) return { l: 0, t: 0 }
    const r = rectOf(g, drawnOf(scope))
    return { l: r.l, t: r.t }
  }
  const rectIn = (el: HTMLElement): Rect => rectOf(el, drawnOf(el.getAttribute('data-id')))
  const onSlide = (r: Rect): Rect => {
    const o = scopeAt()
    return { ...r, l: r.l + o.l, t: r.t + o.t }
  }
  const selEls = (): HTMLElement[] => selRef.current.map((id) => elOf(id)).filter((x): x is HTMLElement => !!x)

  // The stage only exists once the deck has loaded, hence `loc` in the deps.
  useEffect(() => {
    if (!wrap.current || !rootEl.current) return
    const ro = new ResizeObserver(() => {
      if (wrap.current) setArea({ w: wrap.current.clientWidth, h: wrap.current.clientHeight })
      if (rootEl.current) setNarrow(rootEl.current.clientWidth < 640)
      if (rootEl.current) setWide(rootEl.current.clientWidth >= 1000)
    })
    ro.observe(wrap.current)
    ro.observe(rootEl.current)
    return () => ro.disconnect()
  }, [!!loc])
  // P10.5.19 · zoom: 1 is the slide fitted to the pane; zoomed in, `pan` is how far the slide is moved from the middle
  const fitScale0 = Math.max(0.1, Math.min((area.w - 40) / W, (area.h - 40) / H))
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const scale = fitScale0 * zoom
  const zv = useRef({ zoom, pan, fit: fitScale0, area })
  zv.current = { zoom, pan, fit: fitScale0, area }
  /** The slide kept within reach: its edge can come to the middle of the pane, no further. */
  const panIn = (p: { x: number; y: number }, s: number): { x: number; y: number } => {
    const a = zv.current.area
    const mx = Math.max(0, (W * s - a.w) / 2 + a.w / 3)
    const my = Math.max(0, (H * s - a.h) / 2 + a.h / 3)
    return { x: Math.max(-mx, Math.min(mx, p.x)), y: Math.max(-my, Math.min(my, p.y)) }
  }
  /** Zoom to `z` (×fit), keeping the slide's point under `at` (the pointer; the middle when none) where it is. */
  const zoomTo = (z: number, at?: { x: number; y: number }): void => {
    const { zoom: z0, pan: p0, fit } = zv.current
    const z2 = Math.max(1, Math.min(10, z))
    const b = wrap.current?.getBoundingClientRect()
    if (!b) return
    const c = { x: b.left + b.width / 2, y: b.top + b.height / 2 }
    const p = at ?? c
    const k = z2 / z0
    const next = z2 === 1 ? { x: 0, y: 0 } : panIn({ x: p.x - c.x - (p.x - c.x - p0.x) * k, y: p.y - c.y - (p.y - c.y - p0.y) * k }, fit * z2)
    zv.current = { ...zv.current, zoom: z2, pan: next }
    setZoom(z2)
    setPan(next)
  }
  const ZOOMS = [1, 1.5, 2, 3, 4, 6, 8, 10]
  const zoomStep = (dir: 1 | -1): void => {
    const z = zv.current.zoom
    zoomTo(dir > 0 ? ZOOMS.find((x) => x > z + 0.01) ?? 10 : [...ZOOMS].reverse().find((x) => x < z - 0.01) ?? 1)
  }

  // ---------------------------------------------------------------- live images (P10.5.10)
  const liveUrl = useCallback((img: Element): string | null => {
    const l = locRef.current
    if (!l) return null
    const ref = img.getAttribute('data-live') ?? ''
    const info = live.current.get(ref)
    if (info?.shown && info.exists !== false) return info.shown
    const good = img.getAttribute('data-good')
    if (good) return l.base + good
    if (info?.shown) return info.shown
    return l.origin + (img.getAttribute('src') ?? '').split('?')[0]
  }, [])
  const bumpLive = (): void => setLiveTick((t) => t + 1)

  /** The last good copy: kept in the deck once a version of the file has been shown whole. */
  const keepGood = async (ref: string, mtime: number): Promise<void> => {
    const d = doc.current
    if (!d) return
    const imgs = [...d.querySelectorAll(`img[data-live="${CSS.escape(ref)}"]`)]
    if (!imgs.length || imgs.every((i) => i.getAttribute('data-good-mtime') === String(Math.round(mtime)) && i.getAttribute('data-good') && i.getAttribute('data-good-hash'))) return
    const r = await api<{ good: string; mtime: number; hash: string } | null>('deck:keepGood', name, ref, mtime)
    if (!r || doc.current !== d) return
    let looks = false
    for (const i of d.querySelectorAll(`img[data-live="${CSS.escape(ref)}"]`)) {
      // P10.5.14: data-good-hash is what the picture looks like (History says "updated" only when it changes)
      if (i.getAttribute('data-good-hash') !== r.hash || i.getAttribute('data-good') !== r.good) looks = true
      i.setAttribute('data-good', r.good)
      i.setAttribute('data-good-mtime', String(Math.round(r.mtime)))
      i.setAttribute('data-good-hash', r.hash)
    }
    // only a new time on the same picture: nothing worth saving now (it goes with the next edit)
    if (looks) save()
  }
  /** Load a version of the file in the background; swap it in only once it has loaded whole (a script rewriting the plot
   *  leaves it half-written for a moment: the previous version stays meanwhile, no warning). */
  const preload = async (ref: string, mtime: number, tries = 0): Promise<void> => {
    const l = locRef.current
    const info = live.current.get(ref) ?? {}
    live.current.set(ref, info)
    if (!l || info.loading === mtime) return
    info.loading = mtime
    try {
      const res = await fetch(`${l.origin}${liveSrcOf(ref)}?t=${Math.round(mtime)}`, { cache: 'no-store' })
      if (!res.ok) throw new Error(String(res.status))
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      await new Promise<void>((ok, fail) => {
        const im = new Image()
        im.onload = () => (im.naturalWidth > 0 ? ok() : fail(new Error('empty')))
        im.onerror = () => fail(new Error('undecodable'))
        im.src = url
      }).catch((e) => {
        URL.revokeObjectURL(url)
        throw e
      })
      if (info.shown?.startsWith('blob:')) URL.revokeObjectURL(info.shown)
      info.shown = url
      info.mtime = mtime
      info.loading = undefined
      bumpLive()
      void keepGood(ref, mtime)
    } catch {
      info.loading = undefined
      if (tries < 4) setTimeout(() => void preload(ref, mtime, tries + 1), 700)
    }
  }
  const onLive = (st: Record<string, { exists: boolean; mtime: number }>): void => {
    let warnChanged = false
    for (const [ref, s] of Object.entries(st)) {
      const info = live.current.get(ref) ?? {}
      live.current.set(ref, info)
      if (info.exists !== s.exists) warnChanged = true
      info.exists = s.exists
      if (s.exists && s.mtime !== info.mtime) void preload(ref, s.mtime)
    }
    if (warnChanged) bumpLive()
  }
  const onLiveRef = useRef(onLive)
  onLiveRef.current = onLive
  // the linked files: checked once in the background after the deck has drawn, then watched (one watcher per folder)
  const watched = useRef('')
  useEffect(() => {
    const d = doc.current
    if (!d || !loc) return
    const refs = [...new Set([...d.querySelectorAll('img[data-live]')].map((i) => i.getAttribute('data-live') ?? '').filter(Boolean))].sort()
    const key = refs.join('\n')
    if (key === watched.current) return
    watched.current = key
    const fresh = refs.filter((r) => !live.current.has(r))
    const t = setTimeout(() => {
      void api('deck:liveWatch', name, refs)
      if (fresh.length) void api<Record<string, { exists: boolean; mtime: number }>>('deck:liveStat', fresh).then((st) => onLiveRef.current(st))
    }, 50)
    return () => clearTimeout(t)
  }, [ver, loc])

  const missing = (img: Element): boolean => live.current.get(img.getAttribute('data-live') ?? '')?.exists === false

  // ---------------------------------------------------------------- what's drawn
  // While editing text, keep the slide as it is (redrawing would drop the caret).
  const frozenHtml = useRef('')
  const mainHtml = useMemo(() => {
    if (editing) return frozenHtml.current
    frozenHtml.current = slide && loc ? displayHtml(slide, loc.base, loc.origin, liveUrl) : ''
    return frozenHtml.current
  }, [slide, loc, ver, liveTick, editing])
  const thumbs: Thumb[] = useMemo(
    () => (loc ? slides.map((s) => ({ id: s.getAttribute('data-id') ?? '', html: displayHtml(s, loc.base, loc.origin, liveUrl), warn: [...s.querySelectorAll('img[data-live]')].some(missing), hidden: s.hasAttribute('data-hidden'), section: s.getAttribute('data-section') })) : []),
    [slides, loc, ver, liveTick]
  )
  // after the slide is redrawn, the overlay measures again
  const [, setDrawn] = useState(0)
  useLayoutEffect(() => setDrawn((n) => n + 1), [mainHtml, scale])
  // P10.5.6 · shrink to fit: each markdown box's drawn text measured, and the scale it needs kept in the file (on
  // .mx-md, so the presented deck needs no script for it). Again when fonts arrive (KaTeX's, the theme's).
  useLayoutEffect(() => {
    const root = mainRoot.current
    if (!root || mdEditRef.current) return
    let any = false
    for (const d of root.querySelectorAll<HTMLElement>('[data-md]')) {
      const el = elOf(d.getAttribute('data-id'))
      const out = el?.querySelector<HTMLElement>(':scope > .mx-md')
      if (!el || !out) continue
      const k = el.hasAttribute('data-fit') ? fitScale(d) : 1
      if (out.style.fontSize !== (k < 1 ? `${Math.round(k * 100)}%` : '')) {
        setFit(el, k)
        setFit(d, k)
        any = true
      }
    }
    if (any) changed()
  }, [mainHtml, fontTick])
  useEffect(() => {
    const f = (): void => setFontTick((t) => t + 1)
    document.fonts.addEventListener('loadingdone', f)
    return () => document.fonts.removeEventListener('loadingdone', f)
  }, [])
  // the box being typed in: its drawn text hidden (the editor over it shows it)
  useLayoutEffect(() => {
    const out = mdEdit ? drawnOf(mdEdit.id)?.querySelector<HTMLElement>(':scope > .mx-md') : null
    if (out) out.style.visibility = 'hidden'
  })

  // ---------------------------------------------------------------- element ops
  /** P10.5.7–8 · what's drawn follows the file for a shape or connector (its style, ends and drawing). */
  const mirror = (el: HTMLElement): void => {
    const d = drawnOf(el.getAttribute('data-id'))
    if (!d) return
    d.setAttribute('style', el.getAttribute('style') ?? '')
    const p = el.getAttribute('data-p')
    if (p !== null) d.setAttribute('data-p', p)
    const svg = el.querySelector(':scope > svg.mx-shape')
    const old = d.querySelector(':scope > svg.mx-shape')
    if (svg) {
      const n = document.importNode(svg, true)
      if (old) old.replaceWith(n)
      else d.prepend(n)
    }
  }
  /** A shape drawn again at its size, a connector laid out again (and both shown so). */
  const relayout = (el: HTMLElement): void => {
    if (isConn(el)) layoutConn(el, finder(el))
    else if (isShape(el)) drawShape(el)
    else return
    mirror(el)
  }
  /** The connectors stuck to `el` (or to anything inside it) follow it. */
  const rerouteFor = (el: HTMLElement): void => {
    const s = el.closest('section.slide')
    if (!s) return
    const ids = new Set([el, ...el.querySelectorAll('[data-id]')].map((x) => x.getAttribute('data-id')))
    for (const c of s.querySelectorAll<HTMLElement>('.conn')) {
      const a = parseEnd(c.getAttribute('data-from'))?.id
      const b = parseEnd(c.getAttribute('data-to'))?.id
      if ((a && ids.has(a)) || (b && ids.has(b))) relayout(c)
    }
  }
  const place = (el: HTMLElement, r: Rect): void => {
    if (isConn(el)) {
      // its ends carried along with its box
      const pts = parsePts(el.getAttribute('data-p'))
      if (pts) el.setAttribute('data-p', fmtPts(mapPts(pts, rectOf(el), r, connPad(swOf(el)))))
      relayout(el)
    } else {
      setRect(el, r)
      const d = drawnOf(el.getAttribute('data-id'))
      if (d) setRect(d, r)
      if (isShape(el)) relayout(el)
    }
    rerouteFor(el)
  }
  const turn = (el: HTMLElement, deg: number): void => {
    setRot(el, deg)
    const d = drawnOf(el.getAttribute('data-id'))
    if (d) setRot(d, deg)
    rerouteFor(el)
  }
  const addElement = (html: string, select = true): string | null => {
    const sc = scopeEl()
    if (!doc.current || !sc) return null
    checkpoint()
    const t = doc.current.createElement('template')
    t.innerHTML = html.trim()
    const el = t.content.firstElementChild as HTMLElement
    if (!el) return null
    const id = el.getAttribute('data-id') ?? newId('b')
    el.setAttribute('data-id', id)
    sc.appendChild(doc.current.importNode(el, true))
    if (select) setSel([id])
    changed()
    return id
  }
  /** P10.5.5 · the deck's head gets the markdown CSS, and its folder KaTeX (once). */
  const ensureMd = async (): Promise<void> => {
    if (doc.current) ensureMdHead(doc.current)
    await api('deck:ensureKatex', name)
    // DECK.md tells Claude about layouts, the footer, notes and snapshots too (once)
    void api('deck:guide', name)
  }
  /** A markdown text box (T, pasted text): edited like a note. */
  const addText = async (at?: { x: number; y: number }, text = 'Text'): Promise<void> => {
    const l = at ? Math.max(0, at.x - 300) : 160
    const t = at ? Math.max(0, at.y - 50) : 400
    await ensureMd()
    const id = addElement(mdBoxHtml(text, newId('b'), `left:${l}px;top:${t}px;width:600px;height:${Math.min(600, 80 + 60 * text.split('\n').length)}px`))
    // A new empty box (T) starts in typing, its placeholder selected, as in Figma.
    if (id && text === 'Text') setTimeout(() => beginMd(id, true), 60)
  }
  /** P10.5.18 · something dragged in from mille-X (a ticket, note, reference, event, clip): a text box whose markdown
   *  is its card (or a quote with its source), linked to where it came from. */
  const addCard = async (at: { x: number; y: number } | undefined, md: string): Promise<void> => {
    await ensureMd()
    const card = isCardMd(md)
    const w = card ? 720 : 860
    const h = card ? 200 : Math.min(640, 140 + 42 * Math.ceil(md.length / 46))
    const l = Math.round(Math.max(0, Math.min(W - w, (at?.x ?? W / 2) - w / 2)))
    const t = Math.round(Math.max(0, Math.min(H - h, (at?.y ?? H / 2) - h / 2)))
    const id = addElement(mdBoxHtml(md, newId('b'), `left:${l}px;top:${t}px;width:${w}px;height:${h}px;font-size:${card ? 36 : 34}px`))
    if (doc.current) ensureMdHead(doc.current)
    // then the box as tall as what it shows
    setTimeout(() => {
      const d = drawnOf(id)
      const el = elOf(id)
      const out = d?.querySelector<HTMLElement>(':scope > .mx-md')
      if (!d || !el || !out) return
      const cs = getComputedStyle(d)
      const need = Math.ceil(out.scrollHeight + (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0))
      if (need > 20 && Math.abs(need - h) > 4) {
        el.style.height = `${Math.min(H - t, need)}px`
        changed()
      }
    }, 120)
  }
  /** Add an image: from a path (live when it's in the code / research folder) or bytes (frozen). */
  const addImage = async (from: { path?: string; bytes?: Uint8Array; ext?: string }, at?: { x: number; y: number }, isLive = true, source?: From): Promise<void> => {
    if (!loc) return
    const r = await api<{ src: string; live?: string; origin?: string; frozeOutside?: boolean }>('deck:image', name, from, isLive)
    const url = r.src.startsWith('/') ? loc.origin + r.src : loc.base + r.src
    const dims = await naturalSize(url)
    // P10.5.11 · a picture placeholder (selected, dropped on, or the slide's only empty one) takes it, fitted inside
    const phs = slide && !scope ? [...slide.querySelectorAll<HTMLElement>(':scope > [data-ph="pic"]')].filter(isEmptyPh) : []
    const ph = phs.find((p) => selRef.current.includes(p.getAttribute('data-id') ?? '')) ??
      (at ? phs.find((p) => { const r = rectOf(p); return at.x >= r.l && at.x <= r.l + r.w && at.y >= r.t && at.y <= r.t + r.h }) : phs.length === 1 ? phs[0] : undefined)
    const box = ph ? rectOf(ph) : null
    const k = box ? Math.min(box.w / dims.w, box.h / dims.h) : Math.min(1, 900 / dims.w, 700 / dims.h)
    const w = Math.round(dims.w * k)
    const h = Math.round(dims.h * k)
    const l = box ? Math.round(box.l + (box.w - w) / 2) : Math.max(0, Math.min(W - w, (at?.x ?? W / 2) - w / 2))
    const t = box ? Math.round(box.t + (box.h - h) / 2) : Math.max(0, Math.min(H - h, (at?.y ?? H / 2) - h / 2))
    // P10.5.17 · a file copied in from outside the code and research folders keeps its path as where it came from
    const src = r.live || r.origin ? '' : srcAttrs(source ?? (from.path ? { label: from.path.split(/[\\/]/).pop() ?? from.path, open: `file:${from.path}` } : null))
    const id = addElement(`<img class="box" src="${r.src}"${ph ? ' data-ph="pic"' : ''}${r.live ? ` data-live="${r.live}"` : ''}${r.origin ? ` data-origin="${r.origin}"` : ''}${src} alt="" style="left:${l}px;top:${t}px;width:${w}px;height:${h}px">`)
    if (ph && id) {
      // in the placeholder's place in the order (so a caption over it stays over it)
      const img = elOf(id)
      if (img) ph.replaceWith(img)
      changed()
    }
    if (r.live) toast('Linked live: it shows the file as it is now · Freeze in the toolbar copies it in', 'info')
    else if (r.frozeOutside) toast('That file is outside your code / research folders, so it was copied in (frozen)', 'info')
  }
  // ---------------------------------------------------------------- P10.5.7–8 shapes and connectors
  /** The deck's head gets the shapes' CSS, and DECK.md the part about them (once). */
  const ensureShapes = (): void => {
    if (doc.current) ensureShapeHead(doc.current)
    void api('deck:guide', name)
  }
  /** A shape (a markdown box with its drawing behind: text typed in it is centred). */
  const addShape = (kind: ShapeKind, r: Rect): string | null => {
    if (doc.current) ensureMdHead(doc.current)
    void api('deck:ensureKatex', name)
    ensureShapes()
    const id = addElement(shapeHtml(kind, newId('b'), r, (i, st) => mdBoxHtml('', i, st)))
    const el = elOf(id)
    if (el) drawShape(el)
    return id
  }
  /** A line or arrow from a to b (its start stuck to `from`, "b12:e", if given). */
  const addLine = (kind: 'line' | 'arrow', a: Pt, b: Pt, from?: string): string | null => {
    ensureShapes()
    const id = addElement(connHtml(kind, newId('b'), a, b, from))
    const el = elOf(id)
    if (el) layoutConn(el, finder(el))
    return id
  }
  /** Enter with a tool chosen (or no mouse): one in the middle of the slide. */
  const insertDefault = (t: Tool): void => {
    setTool(null)
    const o = scopeAt()
    const c: Pt = [W / 2 - o.l, H / 2 - o.t]
    if (isLineTool(t)) addLine(t, [c[0] - LINE_LEN / 2, c[1]], [c[0] + LINE_LEN / 2, c[1]])
    else {
      const [w, h] = SHAPE_SIZE[t]
      addShape(t, { l: c[0] - w / 2, t: c[1] - h / 2, w, h })
    }
    refocus()
  }
  /** A table, typed in at once (the Notes editor's tables). */
  const addTable = (): void => {
    if (doc.current) ensureMdHead(doc.current)
    void api('deck:ensureKatex', name)
    const md = '| Column | Column | Column |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |'
    const id = addElement(mdBoxHtml(md, newId('b'), 'left:360px;top:340px;width:1200px;height:400px'))
    if (id) setTimeout(() => beginMd(id, false, 2), 60)
  }
  /** An equation: a centred box with $$ $$, the caret between them. */
  const addEquation = (): void => {
    if (doc.current) ensureMdHead(doc.current)
    void api('deck:ensureKatex', name)
    const id = addElement(mdBoxHtml('$$\n\n$$', newId('b'), 'left:460px;top:390px;width:1000px;height:300px;font-size:72px;text-align:center;justify-content:center'))
    if (id) setTimeout(() => beginMd(id, false, 3), 60)
  }
  // ---------------------------------------------------------------- P10.8 the tray
  /** A tray item's markup: fitted into `fit` (a picture keeps its shape), or at its own size centred on `at`. */
  const trayMarkup = async (it: TrayItem, at?: { x: number; y: number }, fit?: Rect): Promise<string | null> => {
    if (!loc) return null
    const r = await api<Placed>('tray:place', name, it.id).catch((e: Error) => (toast(e.message, 'warn'), null))
    if (!r) return null
    let w = r.w
    let h = r.h
    if (r.img) {
      const d = await naturalSize(r.img.src.startsWith('/') ? loc.origin + r.img.src : loc.base + r.img.src)
      const k = fit ? Math.min(fit.w / d.w, fit.h / d.h) : Math.min(1, 900 / d.w, 700 / d.h)
      w = Math.round(d.w * k)
      h = Math.round(d.h * k)
    } else if (fit) {
      w = fit.w
      h = Math.min(fit.h, h)
    }
    const l = fit ? fit.l + (fit.w - w) / 2 : Math.max(0, Math.min(W - w, (at?.x ?? W / 2) - w / 2))
    const t = fit ? fit.t + (r.img ? (fit.h - h) / 2 : 0) : Math.max(0, Math.min(H - h, (at?.y ?? H / 2) - h / 2))
    const style = `left:${Math.round(l)}px;top:${Math.round(t)}px;width:${w}px;height:${h}px${r.style ? `;${r.style}` : ''}`
    const id = newId('b')
    // P10.5.17 · where it came from goes with it (a live image's file is its source already)
    const src = r.img?.live ? '' : srcAttrs(it.from)
    if (r.img) return `<img class="box" data-id="${id}" src="${r.img.src}"${r.img.live ? ` data-live="${r.img.live}"` : ''}${src} alt="" style="${style}">`
    // text and tables from notes stay markdown (edited like a note); quotes and tickets are laid out as cards
    if ((it.kind === 'text' || it.kind === 'table') && it.md?.trim()) {
      await ensureMd()
      return mdBoxHtml(it.md, id, style).replace(/^<div /, `<div${src} `)
    }
    return `<div class="box ${r.cls}" data-id="${id}"${src} style="${style}">${r.html ?? ''}</div>`
  }
  /** A tray item's note goes into the slide's speaker notes (appended). */
  const addSpeakerNote = (s: Element, note: string): void => {
    if (!note.trim() || !doc.current) return
    const was = notesMdOf(s).trim()
    setNotesMd(s, `${was ? `${was}\n\n` : ''}${note.trim()}`)
  }
  /** Dropped on the slide (or Enter on it): where it was released. */
  const placeTray = async (it: TrayItem, at?: { x: number; y: number }): Promise<void> => {
    const html = await trayMarkup(it, at)
    if (!html || !slide) return
    addElement(html)
    addSpeakerNote(slide, it.note)
    changed()
    void api('tray:used', name, it.id, true)
  }
  /** ▸ Make a slide: after this one, its title the note, the item fitted below it. */
  const makeSlideFrom = async (it: TrayItem): Promise<void> => {
    if (!doc.current || !slide) return
    const html = await trayMarkup(it, undefined, { l: 120, t: 280, w: 1680, h: 720 })
    if (!html) return
    checkpoint()
    const s = doc.current.createElement('section')
    s.className = 'slide'
    s.setAttribute('data-id', newId('s'))
    await ensureMd()
    s.innerHTML = `\n  ${titleBox(it.note.trim() || trayLabelOf(it))}\n  ${html}\n`
    slide.after(s)
    addSpeakerNote(s, it.note)
    changed()
    setCur(cur + 1)
    setSel([])
    void api('tray:used', name, it.id, true)
  }
  const removeTray = async (it: TrayItem): Promise<void> => {
    const r = await api<{ item: TrayItem; at: number } | null>('tray:remove', name, it.id)
    if (!r) return
    undo.current.push({ tray: [r] })
    redo.current = []
    refocus()
  }
  const clearUsed = async (): Promise<void> => {
    const gone = tray.map((item, at) => ({ item, at })).filter((x) => x.item.used)
    await api('tray:clearUsed', name)
    if (gone.length) undo.current.push({ tray: gone })
    redo.current = []
    refocus()
  }
  const toggleTray = (): void => {
    const v = trayOpen ? 'off' : 'on'
    localStorage.setItem('millex.deck.tray', v)
    setTrayPref(v)
  }

  const remove = (): void => {
    const els = selEls()
    if (!els.length) return
    checkpoint()
    // connectors stuck to what goes come loose where they are (P10.5.8)
    const gone = new Set(els.flatMap((el) => [el, ...el.querySelectorAll('[data-id]')].map((x) => x.getAttribute('data-id'))))
    els.forEach((el) => el.remove())
    for (const c of slide?.querySelectorAll('.conn') ?? [])
      for (const a of ['data-from', 'data-to']) if (gone.has(parseEnd(c.getAttribute(a))?.id ?? null)) c.removeAttribute(a)
    setSel([])
    changed()
  }
  /** Copies of the selection beside it (Ctrl+D), selected. */
  const duplicate = (): void => {
    const els = selEls()
    if (!els.length) return
    checkpoint()
    const ids: string[] = []
    const map = new Map<string, string>()
    const copies: { c: HTMLElement; r: Rect }[] = []
    for (const el of els) {
      const c = el.cloneNode(true) as HTMLElement
      freshIds(c, map)
      el.parentElement?.appendChild(c)
      copies.push({ c, r: rectIn(el) })
      ids.push(c.getAttribute('data-id')!)
    }
    // copied connectors stick to the copies (P10.5.8)
    remapConns(copies.map((x) => x.c), map)
    for (const { c, r } of copies) place(c, { ...r, l: r.l + 20, t: r.t + 20 })
    setSel(ids)
    changed()
  }
  const order = (how: 'front' | 'forward' | 'backward' | 'back'): void => {
    const els = selEls()
    if (!els.length) return
    checkpoint()
    const sib = (el: Element, dir: 1 | -1): Element | null => {
      let s = dir > 0 ? el.nextElementSibling : el.previousElementSibling
      while (s && (s.tagName === 'SCRIPT' || s.tagName === 'STYLE' || els.includes(s as HTMLElement))) s = dir > 0 ? s.nextElementSibling : s.previousElementSibling
      return s
    }
    const sorted = [...els].sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
    if (how === 'front') for (const el of sorted) el.parentElement?.appendChild(el)
    if (how === 'back') for (const el of [...sorted].reverse()) el.parentElement?.prepend(el)
    if (how === 'forward') for (const el of [...sorted].reverse()) sib(el, 1)?.after(el)
    if (how === 'backward') for (const el of sorted) sib(el, -1)?.before(el)
    changed()
  }
  // ---------------------------------------------------------------- P10.5.6 the text's format
  /** Each selected text box (or the one being typed in) gets `f`; one undo step. */
  const styleText = (f: (el: HTMLElement) => void): void => {
    const els = mdEditRef.current ? [elOf(mdEditRef.current.id)].filter((x): x is HTMLElement => !!x) : selEls().filter(isText)
    if (!els.length) return
    checkpoint()
    for (const el of els) f(el)
    changed()
  }
  const textEls = (): HTMLElement[] => (mdEditRef.current ? [elOf(mdEditRef.current.id)].filter((x): x is HTMLElement => !!x) : selEls().filter(isText))
  /** The box's text size as drawn (its own, or the theme's). */
  const sizeOf = (el: HTMLElement): number => {
    const sh = drawnOf(el.getAttribute('data-id'))
    return Math.round(parseFloat(sh ? getComputedStyle(sh).fontSize : el.style.fontSize) || 44)
  }
  const setSize = (px: number): void => styleText((el) => void (el.style.fontSize = `${Math.max(8, Math.min(400, Math.round(px)))}px`))
  /** Figma's steps: 1 px up to 12, then 2, 4 and 8 as text gets bigger. */
  const stepSize = (up: boolean): void => {
    const els = textEls()
    if (!els.length) return
    const step = (n: number): number => (n < 12 ? 1 : n < 32 ? 2 : n < 72 ? 4 : 8)
    styleText((el) => {
      const n = sizeOf(el)
      el.style.fontSize = `${Math.max(8, Math.min(400, up ? n + step(n) : n - step(n - 1)))}px`
    })
  }
  const setAlignText = (a: 'left' | 'center' | 'right' | 'justify'): void =>
    styleText((el) => (a === 'left' ? el.style.removeProperty('text-align') : el.style.setProperty('text-align', a)))
  /** Top, middle or bottom of the box (a markdown box is a column already; an older one becomes one). */
  const setAnchor = (v: '' | 'center' | 'flex-end'): void =>
    styleText((el) => {
      if (v) el.style.setProperty('justify-content', v)
      else el.style.removeProperty('justify-content')
      if (!isMdBox(el)) {
        for (const [p, x] of [['display', 'flex'], ['flex-direction', 'column']]) v ? el.style.setProperty(p, x) : el.style.removeProperty(p)
      }
    })
  const anchorOf = (el?: HTMLElement): '' | 'center' | 'flex-end' => (el?.style.justifyContent as '' | 'center' | 'flex-end') || ''
  const SPACING = [1, 1.15, 1.3, 1.5, 2]
  const spacingOf = (el?: HTMLElement): number => parseFloat(el?.style.lineHeight ?? '') || 1.3
  const setSpacing = (v: number): void => styleText((el) => (v === 1.3 ? el.style.removeProperty('line-height') : el.style.setProperty('line-height', String(v))))
  const setFont = (v: string): void => styleText((el) => (v ? el.style.setProperty('font-family', v) : el.style.removeProperty('font-family')))
  const setColour = (v: string): void => styleText((el) => (v ? el.style.setProperty('color', v) : el.style.removeProperty('color')))
  /** Shrink to fit: on, the text gets smaller rather than run out of the box (the % shows how much). */
  const toggleFit = (): void => {
    const on = !textEls().every((el) => el.hasAttribute('data-fit'))
    styleText((el) => {
      if (on) el.setAttribute('data-fit', '')
      else {
        el.removeAttribute('data-fit')
        setFit(el, 1)
      }
    })
  }
  /** P10.5.5 · an older box (HTML typed in place) as markdown. */
  const toMd = async (): Promise<void> => {
    const els = selEls().filter((e) => isText(e) && !isMdBox(e))
    if (!els.length) return toast('Select an older text box: this one is markdown already', 'info')
    await ensureMd()
    checkpoint()
    for (const el of els) setMd(el, htmlToMd(el))
    changed()
    toast(`Markdown now${els.length > 1 ? ` (${els.length} boxes)` : ''} \u00b7 double-click to edit it like a note`, 'ok')
  }
  // ---------------------------------------------------------------- P10.5.7–8 the shapes' and lines' look
  const shapeEls = (): HTMLElement[] => selEls().filter((e) => isShape(e) || isConn(e))
  /** Each selected shape / line (`only`: of a kind) gets `f`, drawn again; one undo step. */
  const styleShapes = (f: (el: HTMLElement) => void, only: (el: HTMLElement) => boolean = () => true): void => {
    const els = shapeEls().filter(only)
    if (!els.length) return
    checkpoint()
    for (const el of els) {
      f(el)
      relayout(el)
      rerouteFor(el)
    }
    changed()
  }
  const cssVar = (el: HTMLElement | undefined, v: string): string => el?.style.getPropertyValue(v).trim() ?? ''
  const setFill = (v: string): void => styleShapes((el) => el.style.setProperty('--fill', v), isShape)
  const setStroke = (v: string): void => styleShapes((el) => el.style.setProperty('--stroke', v))
  const setWidth = (n: number): void => styleShapes((el) => el.style.setProperty('--sw', String(n)))
  const setDash = (d: Dash): void => styleShapes((el) => (d ? el.setAttribute('data-dash', d) : el.removeAttribute('data-dash')))
  const setHeads = (h: Heads): void =>
    styleShapes((el) => {
      el.setAttribute('data-heads', h)
      el.setAttribute('data-shape', h === 'none' ? 'line' : 'arrow')
    }, isConn)
  const setRoute = (r: 'straight' | 'elbow'): void => styleShapes((el) => (r === 'elbow' ? el.setAttribute('data-route', 'elbow') : el.removeAttribute('data-route')), isConn)

  // ---------------------------------------------------------------- P10.5.9 the images' look
  const imgEls = (): HTMLElement[] => selEls().filter((e) => e.tagName === 'IMG')
  const styleImgs = (f: (el: HTMLElement) => void): void => {
    const els = imgEls()
    if (!els.length) return
    checkpoint()
    els.forEach(f)
    changed()
  }
  const setRadius = (v: string): void => styleImgs((el) => (v ? el.style.setProperty('border-radius', v) : el.style.removeProperty('border-radius')))
  const borderOf = (el?: HTMLElement): { w: number; c: string } => {
    const w = parseFloat(el?.style.borderWidth ?? '') || 0
    const c = /solid\s+(.+)$/.exec(el?.style.border ?? '')?.[1] ?? 'var(--fg)'
    return { w, c }
  }
  const setBorder = (w: number, c: string): void => styleImgs((el) => (w ? el.style.setProperty('border', `${w}px solid ${c}`) : el.style.removeProperty('border')))
  const toggleShadow = (): void => {
    const on = !imgEls().every((el) => el.style.boxShadow)
    styleImgs((el) => (on ? el.style.setProperty('box-shadow', SHADOW) : el.style.removeProperty('box-shadow')))
  }
  /** Another picture in its place and size (the crop goes; a live link follows the new file). */
  const replaceImage = async (): Promise<void> => {
    const el = imgEls()[0]
    if (!el) return
    const f = await api<string | null>('deck:pickImage')
    if (!f) return
    const r = await api<{ src: string; live?: string; origin?: string }>('deck:image', name, { path: f }, true)
    checkpoint()
    el.setAttribute('src', r.src)
    for (const a of ['data-live', 'data-good', 'data-good-mtime', 'data-good-hash', 'data-origin']) el.removeAttribute(a)
    if (r.live) el.setAttribute('data-live', r.live)
    if (r.origin) el.setAttribute('data-origin', r.origin)
    el.style.removeProperty('object-view-box')
    changed()
    refocus()
  }

  /** The slide's box, in the scope's coordinates (what aligning one object goes by). */
  const scopeBox = (): Rect => {
    const g = scope ? elOf(scope) : null
    if (g) {
      const r = rectIn(g)
      return { l: 0, t: 0, w: r.w, h: r.h }
    }
    return { l: 0, t: 0, w: W, h: H }
  }
  const doAlign = (kind: AlignKind): void => {
    const els = selEls()
    if (!els.length) return
    checkpoint()
    const out = align(els.map(rectIn), kind, els.length === 1 ? scopeBox() : undefined, els.map(rotOfEl))
    els.forEach((el, i) => place(el, out[i]))
    changed()
  }
  const doDistribute = (axis: 'h' | 'v'): void => {
    const els = selEls()
    if (els.length < 3) return toast('Distribute needs three or more', 'info')
    checkpoint()
    const out = distribute(els.map(rectIn), axis, els.map(rotOfEl))
    els.forEach((el, i) => place(el, out[i]))
    changed()
  }
  const group = (): void => {
    const els = selEls()
    if (els.length < 2 || !doc.current) return
    checkpoint()
    const sorted = [...els].sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
    const { group: g, inner } = groupRects(sorted.map(rectIn), sorted.map(rotOfEl))
    const box = doc.current.createElement('div')
    box.className = 'box group'
    const id = newId('g')
    box.setAttribute('data-id', id)
    setRect(box, g)
    // the group sits where the topmost of them was
    sorted[sorted.length - 1].after(box)
    sorted.forEach((el, i) => {
      setRect(el, inner[i])
      box.appendChild(el)
    })
    setSel([id])
    changed()
  }
  const ungroup = (): void => {
    const gs = selEls().filter(isGroup)
    if (!gs.length) return
    checkpoint()
    const ids: string[] = []
    for (const g of gs) {
      const gr = rectIn(g)
      const grot = rotOfEl(g)
      for (const c of boxesIn(g)) {
        const u = ungroupRect(rectIn(c), rotOfEl(c), gr, grot)
        setRect(c, u.r)
        setRot(c, u.rot)
        g.before(c)
        ids.push(c.getAttribute('data-id') ?? '')
      }
      g.remove()
    }
    setSel(ids.filter(Boolean))
    changed()
  }
  const toggleLock = (els = selEls()): void => {
    if (!els.length) return
    checkpoint()
    const lock = !els.every(isLocked)
    for (const el of els) lock ? el.setAttribute('data-locked', '') : el.removeAttribute('data-locked')
    if (lock) setSel([])
    changed()
    toast(lock ? 'Locked: clicks go past it · right-click it to unlock' : 'Unlocked', 'info')
  }
  const copyStyle = (): void => {
    const el = selEls()[0]
    if (!el) return
    const s: Record<string, string> = {}
    for (const p of STYLE_PROPS) {
      const v = el.style.getPropertyValue(p)
      if (v) s[p] = v
    }
    setDeckStyleClip(s)
    toast('Formatting copied · Ctrl+Alt+V puts it on what you select', 'info')
  }
  const pasteStyle = (): void => {
    const els = selEls()
    if (!els.length || !deckStyleClip) return
    checkpoint()
    for (const el of els) {
      for (const p of STYLE_PROPS) el.style.removeProperty(p)
      for (const [p, v] of Object.entries(deckStyleClip)) el.style.setProperty(p, v)
    }
    changed()
  }
  const toggleLive = async (): Promise<void> => {
    const el = selEls()[0]
    if (!el || el.tagName !== 'IMG') return
    try {
      checkpoint()
      const liveRef = el.getAttribute('data-live')
      if (liveRef) {
        const r = missing(el) && el.getAttribute('data-good') ? await api<{ src: string }>('deck:freezeGood', name, el.getAttribute('data-good')) : await api<{ src: string }>('deck:freeze', name, liveRef)
        el.setAttribute('src', r.src)
        el.removeAttribute('data-live')
        el.removeAttribute('data-good')
        el.removeAttribute('data-good-mtime')
        el.removeAttribute('data-good-hash')
        el.setAttribute('data-origin', liveRef)
        toast('Frozen: copied into the deck (assets/)', 'ok')
      } else {
        const origin = el.getAttribute('data-origin')
        if (!origin) return toast('This image has no linked file to follow', 'info')
        const r = await api<{ src: string; live: string }>('deck:unfreeze', origin)
        el.setAttribute('src', r.src)
        el.setAttribute('data-live', r.live)
        el.removeAttribute('data-origin')
        toast('Live again: follows the file', 'ok')
      }
      changed()
    } catch (e) {
      toast((e as Error).message, 'warn')
    }
  }
  /** P10.5.10 · a deleted file's image pointed at another file (or the same one found elsewhere). */
  const relink = async (id: string, path: string): Promise<void> => {
    const el = elOf(id)
    if (!el) return
    const r = await api<{ src: string; live?: string; origin?: string }>('deck:image', name, { path }, true)
    checkpoint()
    el.setAttribute('src', r.src)
    if (r.live) el.setAttribute('data-live', r.live)
    else {
      el.removeAttribute('data-live')
      el.removeAttribute('data-good')
      el.removeAttribute('data-good-mtime')
      el.removeAttribute('data-good-hash')
    }
    if (r.origin) el.setAttribute('data-origin', r.origin)
    setWarnPop(null)
    changed()
    toast(r.live ? 'Linked again' : 'Copied in (frozen): that file is outside your folders', 'ok')
  }

  // ---------------------------------------------------------------- clipboard (P10.5.4)
  const inThumbs = (): boolean => !!thumbsEl.current && thumbsEl.current.contains(document.activeElement)
  const copy = (cut = false): void => {
    const sorting = sorterRef.current
    const slidesMode = sorting || inThumbs() || !selRef.current.length
    if (slidesMode && !inThumbs() && !sorting) return
    const marker = `mille-X deck ${slidesMode ? 'slides' : 'objects'} · ${Date.now().toString(36)}`
    const html = slidesMode ? slideTargets().map((x) => x.outerHTML) : selEls().map((e) => e.outerHTML)
    if (!html.length) return
    setDeckClip({ kind: slidesMode ? 'slides' : 'objects', deck: name, slide: slide?.getAttribute('data-id') ?? '', html, marker })
    void api('clipboard:write', marker)
    if (cut) {
      if (sorting) delSlides(slideTargets())
      else if (slidesMode) delSlide()
      else remove()
    }
  }
  /** Frozen images and good copies of what was copied in another deck come along. */
  const bringAssets = async (el: Element, from: string): Promise<void> => {
    if (from === name) return
    const imgs = [el, ...el.querySelectorAll('[src],[data-good]')].filter((x) => x.hasAttribute('src') || x.hasAttribute('data-good'))
    for (const i of imgs) {
      for (const a of ['src', 'data-good']) {
        const v = i.getAttribute(a)
        if (v && !/^(https?:|data:|\/)/.test(v)) i.setAttribute(a, await api<string>('deck:copyAsset', from, v, name))
      }
    }
  }
  const pasteClip = async (c: NonNullable<typeof deckClip>): Promise<void> => {
    const d = doc.current
    if (!d || !slide) return
    const t = d.createElement('template')
    const els: HTMLElement[] = []
    const map = new Map<string, string>()
    for (const h of c.html) {
      t.innerHTML = h
      const el = t.content.firstElementChild as HTMLElement | null
      if (!el) continue
      const imported = d.importNode(el, true) as HTMLElement
      freshIds(imported, map)
      await bringAssets(imported, c.deck)
      els.push(imported)
    }
    if (!els.length) return
    remapConns(els, map)
    if (els.some((e) => e.matches('[data-md]') || e.querySelector('[data-md]'))) await ensureMd()
    if (els.some((e) => e.matches('.shape, .conn') || e.querySelector('.shape, .conn'))) ensureShapes()
    checkpoint()
    if (c.kind === 'slides') {
      let after: Element = slide
      for (const s of els) {
        after.after(s)
        after = s
      }
      changed()
      setCur(cur + 1)
      setSel([])
      return
    }
    // the same slide: offset each time (20 px); another slide or deck: the same place
    const key = `${c.marker}|${slide.getAttribute('data-id')}`
    const same = c.deck === name && c.slide === slide.getAttribute('data-id')
    pasteN.current = pasteN.current.key === key ? { key, n: pasteN.current.n + 1 } : { key, n: 1 }
    const off = same ? 20 * pasteN.current.n : 0
    const sc = scopeEl()!
    for (const el of els) {
      const r = rectOf(el)
      sc.appendChild(el)
      if (off) place(el, { ...r, l: r.l + off, t: r.t + off })
      else if (isConn(el)) relayout(el)
    }
    setSel(els.map((e) => e.getAttribute('data-id') ?? '').filter(Boolean))
    changed()
  }
  const paste = async (): Promise<void> => {
    const c = await api<{ text: string; html: string; image: Uint8Array | null }>('deck:clipboardRead')
    if (deckClip && c.text === deckClip.marker) return pasteClip(deckClip)
    if (c.image) return addImage({ bytes: c.image, ext: 'png' })
    // text from another app comes in clean (its plain text)
    if (c.text.trim()) addText(undefined, c.text.trim())
  }

  // ---------------------------------------------------------------- slides
  const goSlide = (i: number): void => {
    setCur(Math.max(0, Math.min(slides.length - 1, i)))
    setSel([])
    setScope(null)
  }
  /** P10.5.11 · a new slide after this one, in a layout (by default this one's; after a title slide, title + content). */
  const addSlide = (layout?: LayoutId): HTMLElement | null => {
    if (!doc.current || !slide) return null
    checkpoint()
    const s = doc.current.createElement('section')
    s.className = 'slide'
    s.setAttribute('data-id', newId('s'))
    void ensureMd()
    const l = layout ?? nextLayout(layoutOf(slide))
    s.innerHTML = layoutHtml(l)
    if (l !== 'blank') s.setAttribute('data-layout', l)
    slide.after(s)
    changed()
    setCur(cur + 1)
    setSel([])
    return s
  }
  /** P10.5.11 · this slide in another layout (only untouched placeholders move). */
  const setLayout = (to: LayoutId): void => {
    if (!slide) return
    checkpoint()
    void ensureMd()
    applyLayout(slide, to)
    setSel([])
    changed()
  }
  /** The slides the slide commands act on: the sorter's selection there, else this one. */
  const slideTargets = (): HTMLElement[] => {
    if (sorterRef.current && sortSel.length) return slides.filter((s) => sortSel.includes(s.getAttribute('data-id') ?? ''))
    return slide ? [slide] : []
  }
  /** P10.5.11 · hide (skipped when presenting) or show again. */
  const toggleHidden = (ss = slideTargets()): void => {
    if (!ss.length) return
    checkpoint()
    const hide = !ss.every((s) => s.hasAttribute('data-hidden'))
    for (const s of ss) hide ? s.setAttribute('data-hidden', '') : s.removeAttribute('data-hidden')
    changed()
    toast(hide ? `${ss.length > 1 ? `${ss.length} slides` : 'Slide'} hidden: skipped when presenting` : 'Shown again', 'info')
  }
  /** P10.5.11 · a section starts at this slide (named in the strip), renamed, or removed (null). */
  const setSection = (s: HTMLElement, label: string | null): void => {
    checkpoint()
    if (label === null) s.removeAttribute('data-section')
    else s.setAttribute('data-section', label.trim() || 'Section')
    changed()
  }
  /** Slides (ids) moved before the slide at `before` (the sorter's drag). */
  const moveSlides = (ids: string[], before: number): void => {
    const all = doc.current ? slidesOf(doc.current) : []
    const moving = all.filter((s) => ids.includes(s.getAttribute('data-id') ?? ''))
    if (!moving.length) return
    const anchor = all.slice(before).find((s) => !moving.includes(s)) ?? null
    checkpoint()
    if (anchor) for (const m of moving) anchor.before(m)
    else {
      // to the end, in order
      let after: Element | undefined = all.filter((s) => !moving.includes(s)).pop()
      if (!after) return
      for (const m of moving) {
        after.after(m)
        after = m
      }
    }
    changed()
    setCur(slidesOf(doc.current!).indexOf(moving[0]))
  }
  /** P10.5.15–16 · a snapshot (tickets, the week, deadlines, a note's section, references): into this slide's empty
   *  body (or a new box); `slide`: on a new slide titled after it. */
  const insertSnap = async (snap: string, newSlide = false): Promise<void> => {
    let got: { title: string; md: string }
    try {
      got = await snapMd(snap, doc.current)
    } catch (e) {
      return toast(`Couldn't make it: ${(e as Error).message}`, 'warn')
    }
    await ensureMd()
    const target = newSlide ? addSlide('content') : slide
    if (!target || !doc.current) return
    if (!newSlide) checkpoint()
    const at = dayIso(new Date())
    const body = [...target.querySelectorAll<HTMLElement>(':scope > [data-ph]')].find((b) => ['body', 'left', 'right'].includes(b.getAttribute('data-ph') ?? '') && isEmptyPh(b))
    const title = target.querySelector<HTMLElement>(':scope > [data-ph="title"]')
    if (newSlide && title && isEmptyPh(title)) setMd(title, got.title)
    let el = body ?? null
    if (el) setMd(el, got.md)
    else {
      const t = doc.current.createElement('template')
      t.innerHTML = mdBoxHtml(got.md, newId('b'), 'left:120px;top:280px;width:1680px;height:700px')
      el = doc.current.importNode(t.content.firstElementChild!, true) as HTMLElement
      target.appendChild(el)
    }
    el.setAttribute('data-snap', snap)
    el.setAttribute('data-snap-at', at)
    el.setAttribute('data-fit', '')
    // (tables are drawn at ¾ of the box's size: 40 px reads from the back of the room; references are long, smaller)
    el.style.fontSize = snap === 'refs' ? '28px' : snap.startsWith('note') ? '36px' : '40px'
    setSel([el.getAttribute('data-id') ?? ''])
    changed()
  }
  /** ↻ Refresh: the selected snapshots (or this slide's) made again from their sources, one undo step. */
  const refreshSnaps = async (els = selEls().filter((e) => snapKind(e.getAttribute('data-snap')))): Promise<void> => {
    const list = els.length ? els : slide ? [...slide.querySelectorAll<HTMLElement>('[data-snap]')] : []
    if (!list.length) return toast('No snapshot here: Insert ▸ tickets, the week, deadlines or a note section', 'info')
    const made: [HTMLElement, string][] = []
    for (const el of list) {
      try {
        made.push([el, (await snapMd(el.getAttribute('data-snap') ?? '', doc.current)).md])
      } catch (e) {
        toast(`Couldn't refresh: ${(e as Error).message}`, 'warn')
      }
    }
    if (!made.length) return
    checkpoint()
    const at = dayIso(new Date())
    for (const [el, md] of made) {
      setMd(el, md)
      el.setAttribute('data-snap-at', at)
    }
    changed()
    toast(`Refreshed ${made.length > 1 ? `${made.length} snapshots` : ''} · Ctrl+Z goes back`.replace('  ', ' '), 'ok')
  }
  /** P10.5.16 · a references slide after this one, or the deck's references slide refreshed if there is one. */
  const refsSlide = (): void => {
    const was = doc.current?.querySelector<HTMLElement>('[data-snap="refs"]')
    if (was) {
      const s = was.closest('section.slide')
      if (s) setCur(slidesOf(doc.current!).indexOf(s as HTMLElement))
      void refreshSnaps([was])
      return
    }
    void insertSnap('refs', true)
  }
  /** P10.5.11 · speaker notes typed: kept in the slide (one undo step per stretch of typing). */
  const commitNotes = (id: string, md: string): void => {
    const s = doc.current?.querySelector<HTMLElement>(`section.slide[data-id="${CSS.escape(id)}"]`)
    if (!s || notesMdOf(s) === md) return
    if (!notesDirty.current) checkpoint()
    notesDirty.current = true
    setNotesMd(s, md)
    changed()
  }
  /** Click a trigger in the toolbar (a menu opened by its key). */
  const openMenu = (m: string): void => rootEl.current?.querySelector<HTMLElement>(`[data-menu="${m}"]`)?.click()
  const dupSlide = (): void => {
    if (!slide) return
    checkpoint()
    const c = slide.cloneNode(true) as HTMLElement
    remapConns([c], freshIds(c))
    slide.after(c)
    changed()
    setCur(cur + 1)
  }
  const delSlide = (): void => {
    if (!slide || slides.length < 2) return
    checkpoint()
    slide.remove()
    changed()
    setCur(Math.max(0, cur - 1))
    setSel([])
  }
  /** Several slides (the sorter's selection) deleted; one always stays. */
  const delSlides = (ss: HTMLElement[]): void => {
    const go = ss.filter((_, i) => i < slides.length - 1 || ss.length < slides.length)
    if (!go.length || go.length >= slides.length) return toast('A deck keeps at least one slide', 'info')
    checkpoint()
    const first = slides.indexOf(go[0])
    for (const x of go) x.remove()
    changed()
    setSortSel([])
    setCur(Math.max(0, Math.min(first, slides.length - go.length - 1)))
  }
  /** Several slides duplicated, each after itself. */
  const dupSlides = (ss: HTMLElement[]): void => {
    if (!ss.length) return
    checkpoint()
    const made: string[] = []
    for (const x of ss) {
      const c = x.cloneNode(true) as HTMLElement
      remapConns([c], freshIds(c))
      x.after(c)
      made.push(c.getAttribute('data-id') ?? '')
    }
    changed()
    setSortSel(made)
  }
  const moveSlide = useCallback((from: number, to: number): void => {
    const all = doc.current ? slidesOf(doc.current) : []
    if (from === to || !all[from] || !all[to]) return
    checkpoint()
    const a = all[from]
    if (to > from) all[to].after(a)
    else all[to].before(a)
    changed()
    setCur(to)
  }, [])

  // ---------------------------------------------------------------- pointer: select, move, resize, turn, marquee
  const slidePoint = (cx0: number, cy0: number): { x: number; y: number } => {
    const b = stage.current!.querySelector('.deck-slide-host')!.getBoundingClientRect()
    return { x: (cx0 - b.left) / scale, y: (cy0 - b.top) / scale }
  }
  /** The thing under the pointer (in the scope, not locked): what a click selects. */
  const hit = (x: number, y: number, withLocked = false, ok?: (el: HTMLElement) => boolean): HTMLElement | null => {
    const root = mainRoot.current
    const sc = scopeEl()
    if (!root || !sc) return null
    const scDrawn = scope ? drawnOf(scope) : root.querySelector('section.slide')
    for (const e of root.elementsFromPoint(x, y)) {
      let n = e as HTMLElement | null
      while (n && n.parentElement !== scDrawn) n = n.parentElement
      if (!n || n.tagName === 'SCRIPT') continue
      if (!withLocked && n.hasAttribute('data-locked')) continue
      const el = elOf(n.getAttribute('data-id'))
      if (el && (!ok || ok(el))) return el
    }
    return null
  }
  const others = (moving: string[]): Rect[] => {
    const sc = scopeEl()
    return sc ? boxesIn(sc).filter((e) => !isConn(e) && !moving.includes(e.getAttribute('data-id') ?? '')).map((e) => rotatedBounds(rectIn(e), rotOfEl(e))) : []
  }
  const slideInScope = (): Rect => {
    const o = scopeAt()
    return { l: -o.l, t: -o.t, w: W, h: H }
  }
  const track = (onMove: (ev: PointerEvent) => void, onUp: (ev: PointerEvent) => void): void => {
    let raf = 0
    let last: PointerEvent | null = null
    const move = (ev: PointerEvent): void => {
      last = ev
      if (!raf)
        raf = requestAnimationFrame(() => {
          raf = 0
          if (last) onMove(last)
        })
    }
    const up = (ev: PointerEvent): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      if (raf) cancelAnimationFrame(raf)
      if (last) onMove(last)
      onUp(ev)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const startMove = (e: RPointerEvent, ids: string[]): void => {
    const p0 = slidePoint(e.clientX, e.clientY)
    let targets = ids.map((id) => elOf(id)).filter((x): x is HTMLElement => !!x && !isLocked(x))
    if (!targets.length) return
    const r0 = targets.map(rectIn)
    const b0 = bounds(targets.map((el, i) => rotatedBounds(r0[i], rotOfEl(el))))
    const rest = others(ids)
    const tol = 6 / scale
    let moved = false
    busy.current = true
    track(
      (ev) => {
        const p = slidePoint(ev.clientX, ev.clientY)
        let dx = p.x - p0.x
        let dy = p.y - p0.y
        if (!moved && Math.hypot(dx, dy) * scale < 3) return
        if (!moved) {
          checkpoint()
          moved = true
          // a connector moved on its own comes loose from what isn't moving with it (P10.5.8)
          const movingIds = new Set(targets.flatMap((t) => [t, ...t.querySelectorAll('[data-id]')].map((x) => x.getAttribute('data-id'))))
          for (const t of targets)
            for (const c of [t, ...t.querySelectorAll('.conn')])
              for (const a of ['data-from', 'data-to']) if (isConn(c) && !movingIds.has(parseEnd(c.getAttribute(a))?.id ?? null)) c.removeAttribute(a)
          // Alt-drag: a copy stays behind (below), the selection moves on
          if (ev.altKey) {
            const map = new Map<string, string>()
            const kept: HTMLElement[] = []
            for (const el of targets) {
              const c = el.cloneNode(true) as HTMLElement
              freshIds(c, map)
              kept.push(c)
              el.before(c)
              const dr = drawnOf(el.getAttribute('data-id'))
              if (dr) {
                const dc = dr.cloneNode(true) as HTMLElement
                dc.setAttribute('data-id', c.getAttribute('data-id') ?? '')
                dr.before(dc)
              }
            }
            remapConns(kept, map)
            targets = [...targets]
          }
        }
        if (ev.shiftKey) {
          if (Math.abs(dx) > Math.abs(dy)) dy = 0
          else dx = 0
        }
        let guides: Guide[] = []
        let gaps: Gap[] = []
        if (!ev.ctrlKey) {
          const s = snapMove({ ...b0, l: b0.l + dx, t: b0.t + dy }, rest, tol, slideInScope())
          if (!ev.shiftKey || dy === 0) dx += s.dx
          if (!ev.shiftKey || dx === 0) dy += s.dy
          guides = s.guides
          gaps = s.gaps
        }
        targets.forEach((el, i) => place(el, { ...r0[i], l: r0[i].l + dx, t: r0[i].t + dy }))
        const o = scopeAt()
        setDrag({ guides: guides.map((g) => ({ ...g, at: g.at + (g.axis === 'x' ? o.l : o.t), from: g.from + (g.axis === 'x' ? o.t : o.l), to: g.to + (g.axis === 'x' ? o.t : o.l) })), gaps: gaps.map((g) => ({ ...g, a: g.a + (g.axis === 'x' ? o.l : o.t), b: g.b + (g.axis === 'x' ? o.l : o.t), at: g.at + (g.axis === 'x' ? o.t : o.l) })) })
      },
      () => {
        setDrag(null)
        if (moved) changed()
        settle()
      }
    )
  }

  const startResize = (e: RPointerEvent, handle: Handle): void => {
    const els = selEls().filter((x) => !isLocked(x))
    if (!els.length) return
    const p0 = slidePoint(e.clientX, e.clientY)
    const r0 = els.map(rectIn)
    const rots = els.map(rotOfEl)
    const single = els.length === 1
    const b0 = single ? r0[0] : bounds(r0.map((r, i) => rotatedBounds(r, rots[i])))
    const deg = single ? rots[0] : 0
    const keepDefault = single && (els[0].tagName === 'IMG' || isGroup(els[0]))
    // a group's children are scaled with it
    const kids = els.map((el) => (isGroup(el) ? boxesIn(el).map((k) => ({ k, r: rectIn(k) })) : []))
    const rest = others(selRef.current)
    let moved = false
    busy.current = true
    track(
      (ev) => {
        const p = slidePoint(ev.clientX, ev.clientY)
        const d: [number, number] = [p.x - p0.x, p.y - p0.y]
        if (!moved && Math.hypot(d[0], d[1]) * scale < 2) return
        if (!moved) checkpoint()
        moved = true
        const keep = keepDefault ? !ev.shiftKey : ev.shiftKey
        let nb = resizeRect(b0, deg, handle, d, keep)
        let guides: Guide[] = []
        // snaps to the other objects' and the slide's edges and centres (Ctrl: not); keeping its shape, too
        if (!ev.ctrlKey && !deg) {
          const s = (keep ? snapResizeKeep : snapResize)(nb, handle, rest, 6 / scale, slideInScope())
          nb = s.r
          guides = s.guides
        }
        els.forEach((el, i) => {
          const r = single ? nb : scaleInto(r0[i], b0, nb)
          place(el, r)
          for (const { k, r: kr } of kids[i]) place(k, scaleInto(kr, { l: 0, t: 0, w: r0[i].w, h: r0[i].h }, { l: 0, t: 0, w: r.w, h: r.h }))
        })
        const o = scopeAt()
        setDrag({ guides: guides.map((g) => ({ ...g, at: g.at + (g.axis === 'x' ? o.l : o.t), from: g.from + (g.axis === 'x' ? o.t : o.l), to: g.to + (g.axis === 'x' ? o.t : o.l) })), gaps: [], label: `${Math.round(nb.w)} × ${Math.round(nb.h)}` })
      },
      () => {
        setDrag(null)
        if (moved) changed()
        settle()
      }
    )
  }

  const startRotate = (e: RPointerEvent): void => {
    const el = selEls()[0]
    if (!el || isLocked(el)) return
    const r = onSlide(rectIn(el))
    const centre: [number, number] = [cx(r), cy(r)]
    let moved = false
    busy.current = true
    void e
    track(
      (ev) => {
        const p = slidePoint(ev.clientX, ev.clientY)
        if (!moved) checkpoint()
        moved = true
        let a = dragAngle(centre, [p.x, p.y], ev.shiftKey ? 15 : 0)
        // without Shift, still settle on square angles when close
        if (!ev.shiftKey) {
          const sq = Math.round(a / 90) * 90
          if (Math.abs(a - sq) < 3) a = sq === 180 ? 180 : sq
        }
        turn(el, a)
        setDrag({ guides: [], gaps: [], label: `${Math.round(a)}°` })
      },
      () => {
        setDrag(null)
        if (moved) changed()
        settle()
      }
    )
  }

  const startMarquee = (e: RPointerEvent): void => {
    const p0 = slidePoint(e.clientX, e.clientY)
    const base = e.shiftKey ? selRef.current : []
    const sc = scopeEl()
    if (!sc) return
    const o = scopeAt()
    const items = boxesIn(sc)
      .filter((x) => !isLocked(x))
      .map((x) => ({ id: x.getAttribute('data-id') ?? '', r: rotatedBounds(onSlide(rectIn(x)), rotOfEl(x)) }))
    void o
    busy.current = true
    track(
      (ev) => {
        const p = slidePoint(ev.clientX, ev.clientY)
        const m: Rect = { l: Math.min(p0.x, p.x), t: Math.min(p0.y, p.y), w: Math.abs(p.x - p0.x), h: Math.abs(p.y - p0.y) }
        const inside = items.filter((it) => intersects(it.r, m)).map((it) => it.id)
        setSel([...new Set([...base, ...inside])])
        setDrag({ guides: [], gaps: [], marquee: m })
      },
      () => {
        setDrag(null)
        settle()
      }
    )
  }

  // ---------------------------------------------------------------- P10.5.7–8 drawing shapes and lines, a line's ends
  /** The object under the pointer a line's end would stick to, its nearest anchor, and all its anchors (slide px). */
  /** What a line's end at the pointer sticks to (P10.5.8): an object's anchor when the pointer is near one (SNAP_PX
   *  on screen); with `pin` (Ctrl), the very point of the object under it, kept as it moves (pinned); else nothing,
   *  with the anchors of the object under it shown. */
  const attachAt = (x: number, y: number, skip: HTMLElement | null, pin = false): Attach | null => {
    const q = slidePoint(x, y)
    const sc = scopeEl()
    const t = hit(x, y, false, (el) => !isConn(el) && el !== skip)
    if (pin && t) {
      const r = slideRect(t)
      const rot = rotOfEl(t)
      const a = pinOf(r, rot, [q.x, q.y])
      return { stick: fmtEnd(t.getAttribute('data-id') ?? '', a), p: endPt(r, rot, a).p, all: [], pinned: true, over: t }
    }
    let best: { el: HTMLElement; a: Anchor; p: Pt; dist: number } | null = null
    for (const el of sc ? boxesIn(sc) : []) {
      if (isConn(el) || el === skip || isLocked(el)) continue
      const n = nearestAnchor(slideRect(el), rotOfEl(el), [q.x, q.y])
      if (!best || n.dist < best.dist) best = { el, ...n }
    }
    if (best && best.dist * scale <= SNAP_PX) {
      const all = anchorsOf(slideRect(best.el), rotOfEl(best.el)).map((z) => z.p)
      return { stick: fmtEnd(best.el.getAttribute('data-id') ?? '', best.a), p: best.p, all, pinned: false, over: best.el }
    }
    if (!t) return null
    return { stick: null, p: null, all: anchorsOf(slideRect(t), rotOfEl(t)).map((z) => z.p), pinned: false, over: t }
  }
  /** One end of a line to the pointer: stuck to an anchor it's near, pinned where it is with Ctrl, else free;
   *  Shift: 45° steps. */
  const endTo = (el: HTMLElement, i: 0 | 1, ev: PointerEvent): void => {
    const q = slidePoint(ev.clientX, ev.clientY)
    const o = parentAt(el)
    const att = attachAt(ev.clientX, ev.clientY, el, ev.ctrlKey)
    const pts = parsePts(el.getAttribute('data-p')) ?? [[0, 0], [0, 0]]
    let at: Pt = att?.p ? [att.p[0] - o.l, att.p[1] - o.t] : [q.x - o.l, q.y - o.t]
    if (!att?.p && ev.shiftKey) {
      const [ox, oy] = pts[1 - i]
      const step = Math.PI / 4
      const ang = Math.round(Math.atan2(at[1] - oy, at[0] - ox) / step) * step
      const len = Math.hypot(at[0] - ox, at[1] - oy)
      at = [ox + Math.cos(ang) * len, oy + Math.sin(ang) * len]
    }
    pts[i] = at
    el.setAttribute('data-p', fmtPts(pts))
    const attr = i ? 'data-to' : 'data-from'
    if (att?.stick) el.setAttribute(attr, att.stick)
    else el.removeAttribute(attr)
    relayout(el)
    const hint = att?.pinned ? 'Pinned here' : att?.over && !att.stick ? 'Ctrl: pin here' : null
    setDrag({ guides: [], gaps: [], anchors: att?.all ?? [], hot: att?.p ?? null, pin: !!att?.pinned, hint: hint ? { p: [q.x, q.y], text: hint } : null })
  }
  /** A line's end where it is: pinned to the object under it, or let go (P10.5.8). */
  const pinEnd = (el: HTMLElement, i: 0 | 1, on: boolean): void => {
    const attr = i ? 'data-to' : 'data-from'
    if (!on) {
      checkpoint()
      el.removeAttribute(attr)
      changed()
      return
    }
    const pts = parsePts(el.getAttribute('data-p'))
    if (!pts) return
    const o = parentAt(el)
    const p: Pt = [pts[i][0] + o.l, pts[i][1] + o.t]
    const sc = scopeEl()
    // the topmost object under the end (the last drawn)
    const under = (sc ? boxesIn(sc) : []).filter((x) => !isConn(x) && !isLocked(x) && x !== el).reverse().find((x) => {
      const r = slideRect(x)
      const [fx, fy] = pinOf(r, rotOfEl(x), p)
      const back = endPt(r, rotOfEl(x), [fx, fy]).p
      return Math.hypot(back[0] - p[0], back[1] - p[1]) < 1
    })
    if (!under) return toast('Put the end on an object first', 'info')
    checkpoint()
    el.setAttribute(attr, fmtEnd(under.getAttribute('data-id') ?? '', pinOf(slideRect(under), rotOfEl(under), p)))
    relayout(el)
    changed()
    toast('Pinned: the end keeps this place on the object', 'ok')
  }
  const endKindOf = (el: HTMLElement, i: 0 | 1): 'free' | 'anchor' | 'pin' => {
    const e = parseEnd(el.getAttribute(i ? 'data-to' : 'data-from'))
    return !e ? 'free' : typeof e.a === 'string' ? 'anchor' : 'pin'
  }
  const endMenu = (e: React.MouseEvent, i: 0 | 1): void => {
    const el = selEls()[0]
    if (!el || !isConn(el)) return
    const k = endKindOf(el, i)
    openCtxMenu(e.clientX, e.clientY, [
      k === 'free'
        ? { icon: 'pin', label: 'Pin here (moves with the object under it)', hint: 'Ctrl+click', run: () => pinEnd(el, i, true) }
        : { icon: 'unlink', label: k === 'pin' ? 'Unpin' : 'Let go of the object', hint: 'Ctrl+click', run: () => pinEnd(el, i, false) },
      ...(k === 'anchor' ? [{ icon: 'pin' as const, label: 'Pin here instead of the anchor', run: () => pinEnd(el, i, true) }] : [])
    ], 'P10.5.8')
  }
  const startEnd = (e0: RPointerEvent, i: 0 | 1): void => {
    const el = selEls()[0]
    if (!el || !isConn(el) || isLocked(el)) return
    let moved = false
    const x0 = e0.clientX
    const y0 = e0.clientY
    busy.current = true
    track(
      (ev) => {
        // a click (Ctrl+click pins or lets go) isn't a drag
        if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return
        if (!moved) checkpoint()
        moved = true
        endTo(el, i, ev)
      },
      () => {
        setDrag(null)
        if (moved) changed()
        else if (e0.ctrlKey) pinEnd(el, i, endKindOf(el, i) === 'free')
        settle()
      }
    )
  }
  /** Drag on the slide with a tool: the shape from corner to corner (Shift: square), the line from end to end; a
   *  click: one of the usual size there. Then the tool is put down, as in Figma. */
  const startDraw = (e: RPointerEvent, t: Tool): void => {
    const p0 = slidePoint(e.clientX, e.clientY)
    const o = scopeAt()
    const a: Pt = [p0.x - o.l, p0.y - o.t]
    setTool(null)
    let id: string | null
    if (isLineTool(t)) {
      const att = attachAt(e.clientX, e.clientY, null, e.ctrlKey)
      const s0: Pt = att?.p ? [att.p[0] - o.l, att.p[1] - o.t] : a
      id = addLine(t, s0, s0, att?.stick ?? undefined)
    } else id = addShape(t, { l: a[0], t: a[1], w: 8, h: 8 })
    if (!id) return
    let moved = false
    busy.current = true
    track(
      (ev) => {
        const el = elOf(id)
        if (!el) return
        const q = slidePoint(ev.clientX, ev.clientY)
        const b: Pt = [q.x - o.l, q.y - o.t]
        if (!moved && Math.hypot(b[0] - a[0], b[1] - a[1]) * scale < 4) return
        moved = true
        if (isLineTool(t)) return endTo(el, 1, ev)
        let w = b[0] - a[0]
        let h = b[1] - a[1]
        if (ev.shiftKey) {
          const m = Math.max(Math.abs(w), Math.abs(h))
          w = Math.sign(w || 1) * m
          h = Math.sign(h || 1) * m
        }
        place(el, { l: Math.min(a[0], a[0] + w), t: Math.min(a[1], a[1] + h), w: Math.max(8, Math.abs(w)), h: Math.max(8, Math.abs(h)) })
        setDrag({ guides: [], gaps: [], label: `${Math.round(Math.abs(w))} × ${Math.round(Math.abs(h))}` })
      },
      () => {
        const el = elOf(id)
        if (el && !moved) {
          if (isLineTool(t)) {
            const pts = parsePts(el.getAttribute('data-p')) ?? [a, a]
            el.setAttribute('data-p', fmtPts([pts[0], [pts[0][0] + LINE_LEN, pts[0][1]]]))
            relayout(el)
          } else {
            const [w, h] = SHAPE_SIZE[t]
            place(el, { l: a[0] - w / 2, t: a[1] - h / 2, w, h })
          }
        }
        setDrag(null)
        changed()
        settle()
        refocus()
      }
    )
  }

  // ---------------------------------------------------------------- P10.5.9 cropping an image
  /** object-view-box: inset(t r b l) as fractions */
  const insetOf = (el: HTMLElement): [number, number, number, number] => {
    const m = /inset\(\s*([^)]*)\)/.exec(el.style.getPropertyValue('object-view-box'))
    if (!m) return [0, 0, 0, 0]
    const v = m[1].trim().split(/\s+/).map((x) => (parseFloat(x) || 0) / 100)
    const [t, r = t, b = t, l = r] = v
    return [t, r, b, l]
  }
  /** The kept part `c` of the whole picture `full`: the box becomes `c` (the picture stays where it was). */
  const applyCrop = (el: HTMLElement, full: Rect, c: Rect): void => {
    place(el, c)
    const ins = [(c.t - full.t) / full.h, (full.l + full.w - c.l - c.w) / full.w, (full.t + full.h - c.t - c.h) / full.h, (c.l - full.l) / full.w].map((x) => Math.max(0, Math.round(x * 10000) / 100))
    const v = ins.every((x) => x < 0.01) ? '' : `inset(${ins.map((x) => `${x}%`).join(' ')})`
    for (const x of [el, drawnOf(el.getAttribute('data-id'))]) {
      if (!x) continue
      if (v) x.style.setProperty('object-view-box', v)
      else x.style.removeProperty('object-view-box')
    }
  }
  const beginCrop = (): void => {
    const el = selEls()[0]
    if (!el || el.tagName !== 'IMG' || selRef.current.length !== 1 || isLocked(el)) return
    if (rotOfEl(el)) return toast('Turn it back to 0° to crop it', 'info')
    const id = el.getAttribute('data-id') ?? ''
    const d = drawnOf(id) as HTMLImageElement | null
    const nw = d?.naturalWidth ?? 0
    const nh = d?.naturalHeight ?? 0
    if (!nw || !nh) return toast('The picture hasn’t loaded yet', 'info')
    const B = rectIn(el)
    const [t, r, b, l] = insetOf(el)
    // what shows now (the box fits the kept part's shape inside it), and the whole picture round it
    const k = (nw * (1 - l - r)) / (nh * (1 - t - b))
    const vw = B.w / B.h > k ? B.h * k : B.w
    const vh = B.w / B.h > k ? B.h : B.w / k
    const V: Rect = { l: B.l + (B.w - vw) / 2, t: B.t + (B.h - vh) / 2, w: vw, h: vh }
    const fw = V.w / (1 - l - r)
    const fh = V.h / (1 - t - b)
    const full: Rect = { l: V.l - l * fw, t: V.t - t * fh, w: fw, h: fh }
    checkpoint()
    busy.current = true
    setCrop({ id, full, c: V })
    applyCrop(el, full, V)
  }
  const endCrop = (): void => {
    if (!cropRef.current) return
    cropRef.current = null
    setCrop(null)
    changed()
    settle()
    refocus()
  }
  /** A crop handle drags the kept part's edge (within the picture); inside, the picture moves under it. */
  const startCrop = (e: RPointerEvent, h: Handle | 'pan'): void => {
    const cr = cropRef.current
    const el = cr ? elOf(cr.id) : null
    if (!cr || !el) return
    const p0 = slidePoint(e.clientX, e.clientY)
    const { full: f0, c: c0 } = cr
    const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v))
    track(
      (ev) => {
        const q = slidePoint(ev.clientX, ev.clientY)
        const dx = q.x - p0.x
        const dy = q.y - p0.y
        let full = f0
        let c = c0
        if (h === 'pan') full = { ...f0, l: clamp(f0.l + dx, c0.l + c0.w - f0.w, c0.l), t: clamp(f0.t + dy, c0.t + c0.h - f0.h, c0.t) }
        else {
          const n = resizeRect(c0, 0, h, [dx, dy], ev.shiftKey)
          const l = Math.max(f0.l, n.l)
          const t = Math.max(f0.t, n.t)
          c = { l, t, w: Math.max(20, Math.min(f0.l + f0.w, n.l + n.w) - l), h: Math.max(20, Math.min(f0.t + f0.h, n.t + n.h) - t) }
        }
        cropRef.current = { id: cr.id, full, c }
        setCrop(cropRef.current)
        applyCrop(el, full, c)
        setDrag({ guides: [], gaps: [], label: `${Math.round(c.w)} × ${Math.round(c.h)}` })
      },
      () => setDrag(null)
    )
  }

  // P10.5.19 · Ctrl+wheel (a pinch) zooms where the pointer is; zoomed in, the wheel moves the slide (Shift: across)
  useEffect(() => {
    const w = wrap.current
    if (!w) return
    const onWheel = (e: WheelEvent): void => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
        const k = Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * (e.deltaMode === 1 ? 0.05 : 0.0035))
        return zoomTo(zv.current.zoom * k, { x: e.clientX, y: e.clientY })
      }
      if (zv.current.zoom <= 1 || (e.target as HTMLElement).closest?.('.deck-mdedit')) return
      e.preventDefault()
      const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX
      const dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY
      const next = panIn({ x: zv.current.pan.x - dx, y: zv.current.pan.y - dy }, zv.current.fit * zv.current.zoom)
      zv.current = { ...zv.current, pan: next }
      setPan(next)
    }
    w.addEventListener('wheel', onWheel, { passive: false })
    return () => w.removeEventListener('wheel', onWheel)
  }, [!!loc])
  // Space held (or the middle button): dragging moves the slide, as in Figma
  const spaceDown = useRef(false)
  const [panning, setPanning] = useState<'ready' | 'drag' | null>(null)
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      if (e.code !== 'Space') return
      const t = e.target as HTMLElement | null
      const inStage = !!t && !!wrap.current?.contains(t) && !t.closest('[contenteditable="true"], .cm-editor, input, textarea')
      if (e.type === 'keydown' && inStage && zv.current.zoom > 1) {
        e.preventDefault()
        if (!spaceDown.current) setPanning((p) => p ?? 'ready')
        spaceDown.current = true
      } else if (e.type === 'keyup' && spaceDown.current) {
        spaceDown.current = false
        setPanning((p) => (p === 'drag' ? p : null))
      }
    }
    addEventListener('keydown', key, true)
    addEventListener('keyup', key, true)
    return () => {
      removeEventListener('keydown', key, true)
      removeEventListener('keyup', key, true)
    }
  }, [])
  const startPan = (e: React.PointerEvent): void => {
    if (!(e.button === 1 || (e.button === 0 && spaceDown.current))) return
    e.preventDefault()
    e.stopPropagation()
    const x0 = e.clientX
    const y0 = e.clientY
    const p0 = zv.current.pan
    setPanning('drag')
    const move = (ev: PointerEvent): void => {
      const next = panIn({ x: p0.x + ev.clientX - x0, y: p0.y + ev.clientY - y0 }, zv.current.fit * zv.current.zoom)
      zv.current = { ...zv.current, pan: next }
      setPan(next)
    }
    const up = (): void => {
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
      setPanning(spaceDown.current ? 'ready' : null)
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
  }

  const onPointerDown = (e: RPointerEvent): void => {
    if (e.button !== 0) return
    setWarnPop(null)
    // a press outside the crop ends it; with a tool, it draws
    if (cropRef.current) return endCrop()
    if (tool) {
      wrap.current?.focus()
      return startDraw(e, tool)
    }
    const el = hit(e.clientX, e.clientY)
    const id = el?.getAttribute('data-id') ?? null
    if (editing && id === editing) return // the caret moves inside the text
    // P10.5.13: Ctrl+click on a link goes there (as in notes)
    const href = (e.ctrlKey || e.metaKey) && !editing ? linkAt(e.clientX, e.clientY) : null
    if (href) {
      e.preventDefault()
      return followLink(href)
    }
    if (editing) commitText()
    wrap.current?.focus()
    if (!el || !id) {
      if (!e.shiftKey) setSel([])
      return startMarquee(e)
    }
    let next = selRef.current
    if (e.shiftKey) {
      next = next.includes(id) ? next.filter((x) => x !== id) : [...next, id]
      setSel(next)
      if (!next.includes(id)) return
    } else if (!next.includes(id)) {
      next = [id]
      setSel(next)
    }
    startMove(e, next)
  }
  const onHoverMove = (e: React.PointerEvent): void => {
    if (busy.current || e.buttons) return
    const el = hit(e.clientX, e.clientY)
    const id = el?.getAttribute('data-id') ?? null
    if (id !== hover) setHover(id)
    if (e.altKey !== alt) setAlt(e.altKey)
  }
  const onDoubleClick = (e: React.MouseEvent): void => {
    const el = hit(e.clientX, e.clientY)
    if (!el) return
    const id = el.getAttribute('data-id')!
    if (isGroup(el)) {
      setScope(id)
      setSel([])
      return
    }
    if (el.tagName === 'IMG') {
      setSel([id])
      selRef.current = [id]
      return beginCrop()
    }
    if (el.getAttribute('data-ph') === 'pic' && isEmptyPh(el)) {
      setSel([id])
      selRef.current = [id]
      return run('image')
    }
    if (!isText(el)) return
    if (isMdBox(el)) beginMd(id)
    else beginText(id)
  }
  /** P10.5.5 · a markdown box opens in the Notes editor, laid over it (`all`: its text selected, for a new box). */
  const beginMd = (id: string, all = false, caret?: number): void => {
    const el = elOf(id)
    if (!el || !isMdBox(el)) return
    if (editing) commitText()
    setSel([id])
    mdVal.current = mdOf(el)
    setMdEdit({ id, md: mdVal.current, all, caret })
    setDeckMdEditing(true)
    busy.current = true
  }
  /** Back onto the slide: rendered into the box (an emptied box goes, as in Figma). */
  const commitMd = (focus = true): void => {
    const me = mdEditRef.current
    if (!me) return
    mdEditRef.current = null
    setMdEdit(null)
    setDeckMdEditing(false)
    const el = elOf(me.id)
    const md = mdVal.current.replace(/\s+$/, '')
    // (a shape keeps its box when its text is emptied)
    if (el && !md.trim() && !isShape(el)) {
      checkpoint()
      el.remove()
      setSel([])
      changed()
    } else if (el && md !== mdOf(el)) {
      checkpoint()
      setMd(el, md)
      if (doc.current) ensureMdHead(doc.current) // (a card's CSS, the first time there's one)
      changed()
    } else setVer((v) => v + 1)
    settle()
    if (focus) refocus()
  }
  const beginText = (id: string): void => {
    const d = drawnOf(id)
    if (!d) return
    setSel([id])
    setEditing(id)
    setDeckEditing(true)
    busy.current = true
    d.contentEditable = 'true'
    d.focus()
    d.addEventListener('blur', commitText, { once: true })
  }
  const commitText = (): void => {
    const id = editing ?? [...(mainRoot.current?.querySelectorAll<HTMLElement>('[contenteditable="true"]') ?? [])][0]?.getAttribute('data-id') ?? null
    const sh = drawnOf(id)
    const el = elOf(id)
    setDeckEditing(false)
    setEditing(null)
    if (sh && el) {
      sh.removeAttribute('contenteditable')
      if (sh.innerHTML !== el.innerHTML) {
        checkpoint()
        el.innerHTML = sh.innerHTML
        changed()
      }
    }
    settle()
  }

  // ---------------------------------------------------------------- right-click (registered commands with their keys)
  const hintOf = (a: DeckAction): string | undefined => {
    const k = primaryKey(`deck.${a}`)
    return k ? keyLabel(k) : undefined
  }
  const item = (a: DeckAction, icon: IconName, label: string, danger = false): CtxItem => ({ icon, label, run: () => run(a), hint: hintOf(a), danger })

  // ---------------------------------------------------------------- P10.9 present · P10.5.12 builds · P10.5.13 links
  /** Present or practise what's on disk: unsaved edits are written first. */
  const presentNow = async (o: { from: number; practice?: boolean; audienceOnly?: boolean }): Promise<void> => {
    if (saveT.current) {
      clearTimeout(saveT.current)
      saveT.current = null
      await write()
    }
    await api('deck:present', name, o)
  }
  const buildNo = (el: Element): number => Number(el.getAttribute('data-build') ?? 0)
  /** Builds on the slide numbered 1, 2, 3… again (no gaps), in their order. */
  const renumberBuilds = (s: Element): void => {
    const ns = [...new Set([...s.querySelectorAll('[data-build]')].map(buildNo))].sort((a, b) => a - b)
    s.querySelectorAll('[data-build]').forEach((el) => el.setAttribute('data-build', String(ns.indexOf(buildNo(el)) + 1)))
  }
  /** Appears on click: the selection gets the next number on the slide (together), or loses it. */
  const toggleBuild = (els = selEls()): void => {
    if (!els.length || !slide) return toast('Select what should appear on click', 'info')
    checkpoint()
    const on = !els.every((el) => el.hasAttribute('data-build'))
    const n = Math.max(0, ...[...slide.querySelectorAll('[data-build]')].filter((x) => !els.includes(x as HTMLElement)).map(buildNo)) + 1
    for (const el of els) on ? el.setAttribute('data-build', String(n)) : el.removeAttribute('data-build')
    renumberBuilds(slide)
    changed()
    if (on) toast(`Appears on click ${n} · fades in on → while presenting`, 'info')
  }
  /** Move the selection's build one click earlier or later (swapping with what's there). */
  const shiftBuild = (els: HTMLElement[], d: 1 | -1): void => {
    if (!slide || !els.length) return
    checkpoint()
    const from = buildNo(els[0])
    const to = from + d
    if (to < 1) return
    for (const el of slide.querySelectorAll<HTMLElement>(`[data-build="${to}"]`)) if (!els.includes(el)) el.setAttribute('data-build', String(from))
    for (const el of els) el.setAttribute('data-build', String(to))
    renumberBuilds(slide)
    changed()
  }
  /** A jump link on a slide (Ctrl+click in the editor): another slide here, or the place in mille-X. */
  // P10.5.18 · a card's look: auto (follows the slide), light, dark or see-through; black and white on top
  const CARD_LOOKS = ['', 'light', 'dark', 'clear'] as const
  const cardEls = (): HTMLElement[] => selEls().filter(hasCard)
  const lookOf = (el: HTMLElement): { look: string; mono: boolean } => {
    const t = (el.getAttribute('data-card') ?? '').split(/\s+/)
    return { look: CARD_LOOKS.find((x) => x && t.includes(x)) ?? '', mono: t.includes('mono') }
  }
  const setCardLook = (els: HTMLElement[], f: (was: { look: string; mono: boolean }) => { look: string; mono: boolean }): void => {
    if (!els.length) return
    checkpoint()
    for (const el of els) {
      const n = f(lookOf(el))
      const v = [n.look, n.mono ? 'mono' : ''].filter(Boolean).join(' ')
      if (v) el.setAttribute('data-card', v)
      else el.removeAttribute('data-card')
    }
    if (doc.current) ensureMdHead(doc.current)
    changed()
  }
  const followLink = (href: string): void => {
    const n = slideOfHref(href)
    if (n) return goSlide(n - 1)
    openPlace(href)
  }
  // a rename (P10.7) writes what isn't saved yet first
  useEffect(() => {
    const f = async (): Promise<void> => {
      if (!saveT.current) return
      clearTimeout(saveT.current)
      saveT.current = null
      await write()
    }
    deckFlush.set(name, f)
    return () => void (deckFlush.get(name) === f && deckFlush.delete(name))
  }, [name])
  // the link box (Ctrl+Alt+K in a text box) offers this deck's slides
  useEffect(() => {
    setSlidePlaces(() =>
      doc.current
        ? slidesOf(doc.current).map((s, i) => ({ n: i + 1, title: (s.querySelector('.mx-md, .text:not([data-md])')?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60) }))
        : []
    )
    return () => setSlidePlaces(null)
  }, [])
  const linkAt = (x: number, y: number): string | null => {
    for (const e of mainRoot.current?.elementsFromPoint(x, y) ?? []) {
      const a = (e as HTMLElement).closest?.('[data-go],a[href]')
      if (a) return a.getAttribute('data-go') ?? a.getAttribute('href')
    }
    return null
  }
  const onContextMenu = (e: React.MouseEvent): void => {
    e.preventDefault()
    const el = hit(e.clientX, e.clientY)
    const locked = hit(e.clientX, e.clientY, true)
    const items: CtxItem[] = []
    if (locked && isLocked(locked) && locked !== el) items.push({ icon: 'unlock', label: 'Unlock', run: () => toggleLock([locked]) })
    if (el) {
      const id = el.getAttribute('data-id') ?? ''
      if (!selRef.current.includes(id)) setSel([id])
      const n = selRef.current.includes(id) ? selRef.current.length : 1
      items.push(item('cut', 'scissors', 'Cut'), item('copy', 'copy', 'Copy'), item('paste', 'clipboard', 'Paste'), item('duplicate', 'copy', 'Duplicate'))
      if (n > 1) items.push(item('group', 'group', 'Group'))
      if (isGroup(el)) items.push(item('ungroup', 'ungroup', 'Ungroup'))
      if (el.tagName === 'IMG' && n === 1) items.push(item('crop', 'crop', 'Crop'))
      if (hasCard(el)) {
        const lk = lookOf(el)
        const els = selRef.current.includes(id) ? selEls().filter(hasCard) : [el]
        for (const [v, label] of [['', 'Card: as the slide'], ['light', 'Card: light'], ['dark', 'Card: dark'], ['clear', 'Card: see-through']] as const)
          items.push({ icon: 'fill', label: `${label}${lk.look === v ? '  ✓' : ''}`, run: () => setCardLook(els, (w) => ({ ...w, look: v })), hint: v === '' ? hintOf('cardLook') : undefined })
        items.push({ icon: 'eye', label: `Card: black & white${lk.mono ? '  ✓' : ''}`, run: () => setCardLook(els, (w) => ({ ...w, mono: !lk.mono })), hint: hintOf('cardMono') })
      }
      // P10.5.17 · where it came from: a look on hover, a click goes there
      const src = sourceOf(el)
      if (src) {
        const img = el.tagName === 'IMG' ? ((drawnOf(id) as HTMLImageElement | null)?.currentSrc ?? undefined) : undefined
        items.unshift({ icon: 'source', label: `Source: ${src.label.length > 34 ? `${src.label.slice(0, 33)}…` : src.label}`, run: () => void goToSource(src), hint: hintOf('source'), preview: () => <SourcePreview s={src} img={img} /> })
      }
      // P10.5.12 · appears on click, and its place in the order
      const bEls = selRef.current.includes(id) ? selEls() : [el]
      const bn = bEls.every((x) => x.hasAttribute('data-build')) ? buildNo(bEls[0]) : 0
      items.push({ icon: 'play', label: bn ? `Appears on click ${bn} · remove` : 'Appears on click', run: () => toggleBuild(bEls), hint: hintOf('build') })
      if (bn > 1) items.push({ icon: 'up', label: 'Appears a click earlier', run: () => shiftBuild(bEls, -1) })
      if (bn && slide && bn < Math.max(...[...slide.querySelectorAll('[data-build]')].map(buildNo))) items.push({ icon: 'down', label: 'Appears a click later', run: () => shiftBuild(bEls, 1) })
      // P10.5.13 · a jump link under the pointer
      const href = linkAt(e.clientX, e.clientY)
      if (href) items.unshift({ icon: 'link', label: `Go to ${placeLabel(href)}`, run: () => followLink(href), hint: 'Ctrl+click' })
      items.push(item('front', 'front', 'Bring to front'), item('back', 'backward', 'Send to back'), item('lock', 'lock', 'Lock'), item('copyStyle', 'copy', 'Copy formatting'))
      if (deckStyleClip) items.push(item('pasteStyle', 'clipboard', 'Paste formatting'))
      items.push(item('delete', 'bin', 'Delete', true))
    } else {
      items.push(item('paste', 'clipboard', 'Paste'), item('selectAll', 'layout', 'Select all'), item('newSlide', 'slide', 'New slide'))
    }
    openCtxMenu(e.clientX, e.clientY, items, 'P10.5.4')
  }
  const slideMenu = useCallback((): CtxItem[] => [
    { icon: 'scissors', label: 'Cut slide', hint: hintOf('cut'), run: () => { thumbsEl.current?.focus(); runRef.current('cut') } },
    { icon: 'copy', label: 'Copy slide', hint: hintOf('copy'), run: () => { thumbsEl.current?.focus(); runRef.current('copy') } },
    { icon: 'clipboard', label: 'Paste slides', hint: hintOf('paste'), run: () => { thumbsEl.current?.focus(); runRef.current('paste') } },
    { icon: 'copy', label: 'Duplicate slide', hint: hintOf('dupSlide'), run: () => runRef.current('dupSlide') },
    { icon: 'slide', label: 'New slide', hint: hintOf('newSlide'), run: () => runRef.current('newSlide') },
    { icon: 'layout', label: 'Layout…', hint: hintOf('layout'), run: () => runRef.current('layout') },
    { icon: 'eyeOff', label: slidesRef.current[curRef.current]?.hasAttribute('data-hidden') ? 'Show slide' : 'Hide slide', hint: hintOf('hideSlide'), run: () => runRef.current('hideSlide') },
    slidesRef.current[curRef.current]?.hasAttribute('data-section')
      ? { icon: 'section', label: 'Remove section', run: () => { const s = slidesRef.current[curRef.current]; if (s) secRef.current(s, null) } }
      : { icon: 'section', label: 'Start a section here', hint: hintOf('section'), run: () => runRef.current('section') },
    { icon: 'bin', label: 'Delete slide', danger: true, run: () => { thumbsEl.current?.focus(); runRef.current('delete') } }
  ], [])
  const secRef = useRef(setSection)
  secRef.current = setSection
  const slidesRef = useRef(slides)
  slidesRef.current = slides
  const curRef = useRef(cur)
  curRef.current = cur
  /** The sorter's right-click: on its selection. */
  const sortMenu = (): CtxItem[] => {
    const ss = slideTargets()
    const n = ss.length > 1 ? ` (${ss.length})` : ''
    return [
      { icon: 'slide', label: 'Open', hint: 'Enter', run: () => closeSorter(cur) },
      { icon: 'copy', label: `Duplicate${n}`, hint: hintOf('duplicate'), run: () => dupSlides(ss) },
      { icon: 'copy', label: `Copy${n}`, hint: hintOf('copy'), run: () => copy() },
      { icon: 'scissors', label: `Cut${n}`, hint: hintOf('cut'), run: () => copy(true) },
      { icon: 'clipboard', label: 'Paste after', hint: hintOf('paste'), run: () => void paste() },
      { icon: 'eyeOff', label: ss.every((s) => s.hasAttribute('data-hidden')) ? `Show${n}` : `Hide${n}`, hint: hintOf('hideSlide'), run: () => toggleHidden(ss) },
      ss[0]?.hasAttribute('data-section')
        ? { icon: 'section', label: 'Remove section', run: () => setSection(ss[0], null) }
        : { icon: 'section', label: 'Start a section here', run: () => { setSection(ss[0], 'Section'); closeSorter(slides.indexOf(ss[0])); setSecEdit(ss[0].getAttribute('data-id')) } },
      { icon: 'bin', label: `Delete${n}`, danger: true, hint: hintOf('delete'), run: () => delSlides(ss) }
    ]
  }
  const setSortCols = useCallback((n: number) => void (sortCols.current = n), [])

  // ---------------------------------------------------------------- commands (keys, palette, right-click)
  const nudge = (dx: number, dy: number): void => {
    const els = selEls().filter((x) => !isLocked(x))
    if (!els.length) {
      if (dx > 0 || dy > 0) goSlide(cur + 1)
      else goSlide(cur - 1)
      return
    }
    checkpoint()
    for (const el of els) {
      const r = rectIn(el)
      place(el, { ...r, l: r.l + dx, t: r.t + dy })
    }
    setDrawn((n) => n + 1)
    save()
  }
  const cycle = (dir: 1 | -1): void => {
    const sc = scopeEl()
    if (!sc) return
    const ids = boxesIn(sc).filter((x) => !isLocked(x)).map((x) => x.getAttribute('data-id') ?? '')
    if (!ids.length) return
    const i = ids.indexOf(selRef.current[0] ?? '')
    setSel([ids[(i + dir + ids.length) % ids.length]])
  }
  /** The deck's keys in the sorter act on its selection of slides. True if done. */
  const sorterRun = (a: DeckAction): boolean => {
    const ids = thumbs.map((t) => t.id)
    const at = Math.max(0, ids.indexOf(sortSel[sortSel.length - 1] ?? ids[cur]))
    const step = (d: number): void => {
      const j = Math.max(0, Math.min(ids.length - 1, at + d))
      setSortSel([ids[j]])
      setCur(j)
    }
    switch (a) {
      case 'selectAll': return setSortSel(ids), true
      case 'delete': return delSlides(slideTargets()), true
      case 'duplicate': case 'dupSlide': return dupSlides(slideTargets()), true
      case 'left': return step(-1), true
      case 'right': return step(1), true
      case 'up': return step(-sortCols.current), true
      case 'down': return step(sortCols.current), true
      case 'edit': return closeSorter(at), true
      case 'sorter': return closeSorter(at), true
      default: return false
    }
  }
  const openSorter = (): void => {
    if (mdEditRef.current) commitMd(false)
    setSortSel(slide ? [slide.getAttribute('data-id') ?? ''] : [])
    setSorter(true)
    setTimeout(() => sorterEl.current?.focus(), 0)
  }
  const closeSorter = (i = cur): void => {
    setSorter(false)
    goSlide(i)
    refocus()
  }
  const run = (a: DeckAction): void => {
    if (sorterRef.current && sorterRun(a)) return
    const thumbs = inThumbs()
    switch (a) {
      case 'sorter': return openSorter()
      case 'hideSlide': return toggleHidden()
      case 'section': {
        const s = slideTargets()[0]
        if (!s) return
        if (!s.hasAttribute('data-section')) setSection(s, 'Section')
        return setSecEdit(s.getAttribute('data-id'))
      }
      case 'layout': return openMenu('layout')
      case 'theme': return openMenu('theme')
      case 'snap': return openMenu('snap')
      case 'snapRefresh': return void refreshSnaps()
      case 'refsSlide': return refsSlide()
      case 'notes': {
        if (!notesOpen) {
          setNotesOpen(true)
          setTimeout(() => rootEl.current?.querySelector<HTMLElement>('.deck-notes .cm-content')?.focus(), 60)
          return
        }
        const inNotes = !!rootEl.current?.querySelector('.deck-notes')?.contains(document.activeElement)
        if (inNotes) return refocus()
        return setNotesOpen(false)
      }
      case 'undo': return undoOnce()
      case 'redo': return redoOnce()
      case 'selectAll': {
        const sc = scopeEl()
        return setSel(sc ? boxesIn(sc).filter((x) => !isLocked(x)).map((x) => x.getAttribute('data-id') ?? '') : [])
      }
      case 'nextObj': return cycle(1)
      case 'prevObj': return cycle(-1)
      case 'delete': return thumbs ? delSlide() : remove()
      case 'duplicate': return thumbs ? dupSlide() : duplicate()
      case 'copy': return copy()
      case 'cut': return copy(true)
      case 'paste': return void paste()
      case 'copyStyle': return copyStyle()
      case 'pasteStyle': return pasteStyle()
      case 'group': return group()
      case 'ungroup': return ungroup()
      case 'lock': return toggleLock()
      case 'alignLeft': return doAlign('left')
      case 'alignCentre': return doAlign('centre')
      case 'alignRight': return doAlign('right')
      case 'alignTop': return doAlign('top')
      case 'alignMiddle': return doAlign('middle')
      case 'alignBottom': return doAlign('bottom')
      case 'distH': return doDistribute('h')
      case 'distV': return doDistribute('v')
      case 'front': case 'forward': case 'backward': case 'back': return order(a)
      case 'left': return thumbs ? goSlide(cur - 1) : nudge(-1, 0)
      case 'right': return thumbs ? goSlide(cur + 1) : nudge(1, 0)
      case 'up': return thumbs ? goSlide(cur - 1) : nudge(0, -1)
      case 'down': return thumbs ? goSlide(cur + 1) : nudge(0, 1)
      case 'left10': return nudge(-10, 0)
      case 'right10': return nudge(10, 0)
      case 'up10': return nudge(0, -10)
      case 'down10': return nudge(0, 10)
      case 'edit': {
        const el = selEls()[0]
        if (tool) return insertDefault(tool)
        if (cropRef.current) return endCrop()
        if (el && isGroup(el)) {
          setScope(el.getAttribute('data-id'))
          setSel([])
        } else if (el?.tagName === 'IMG') beginCrop()
        else if (el && isMdBox(el)) beginMd(el.getAttribute('data-id') ?? '')
        else if (el && isText(el)) beginText(el.getAttribute('data-id') ?? '')
        return
      }
      case 'text': return void addText()
      case 'image': return void api<string | null>('deck:pickImage').then((f) => { if (f) void addImage({ path: f }) })
      case 'newSlide': return void addSlide()
      case 'dupSlide': return dupSlide()
      case 'nextSlide': return goSlide(cur + 1)
      case 'prevSlide': return goSlide(cur - 1)
      case 'present': return void presentNow({ from: 1 })
      case 'presentHere': return void presentNow({ from: cur + 1 })
      case 'practice': return void presentNow({ from: 1, practice: true })
      case 'presentAudience': return void presentNow({ from: cur + 1, audienceOnly: true })
      case 'build': return toggleBuild()
      case 'rename': return renameDeck(name, rootEl.current?.querySelector('.deck-name'))
      case 'tray':
        return toggleTray()
      case 'bigger': return stepSize(true)
      case 'smaller': return stepSize(false)
      case 'textLeft': return setAlignText('left')
      case 'textCentre': return setAlignText('center')
      case 'textRight': return setAlignText('right')
      case 'textJustify': return setAlignText('justify')
      case 'anchor': {
        const xs: ('' | 'center' | 'flex-end')[] = ['', 'center', 'flex-end']
        return setAnchor(next(xs, xs.indexOf(anchorOf(textEls()[0]))))
      }
      case 'spacing': return setSpacing(next(SPACING, SPACING.indexOf(spacingOf(textEls()[0]))))
      case 'fit': return toggleFit()
      case 'font': return setFont(next(FONTS, FONTS.findIndex((f) => cssNorm('font-family', f.v) === (textEls()[0]?.style.fontFamily ?? ''))).v)
      case 'colour': return setColour(next(COLOURS, COLOURS.findIndex((c) => cssNorm('color', c.v) === (textEls()[0]?.style.color ?? ''))).v)
      case 'toMd': return void toMd()
      case 'rect': case 'round': case 'ellipse': case 'tri': case 'callout': case 'line': case 'arrow':
        return setTool(tool === a ? null : a)
      case 'table': return addTable()
      case 'equation': return addEquation()
      case 'fill': {
        const el = shapeEls().find(isShape)
        return setFill(next(FILLS, FILLS.findIndex((f) => f.v === cssVar(el, '--fill'))).v)
      }
      case 'stroke': return setStroke(next(STROKES, STROKES.findIndex((f) => f.v === cssVar(shapeEls()[0], '--stroke'))).v)
      case 'width': return setWidth(next(WIDTHS, WIDTHS.indexOf(shapeEls()[0] ? swOf(shapeEls()[0]) : 4)))
      case 'dash': return setDash(next(DASHES, DASHES.indexOf(shapeEls()[0] ? dashOf(shapeEls()[0]) : '')))
      case 'heads': {
        const el = shapeEls().find(isConn)
        return setHeads(next(HEADS, HEADS.indexOf(el ? headsOf(el) : 'none')))
      }
      case 'route': {
        const el = shapeEls().find(isConn)
        return setRoute(el && routeOf(el) === 'elbow' ? 'straight' : 'elbow')
      }
      case 'crop': return cropRef.current ? endCrop() : beginCrop()
      case 'feedback': {
        void api<{ note: string; project: string; title: string; at: string; practice: boolean }[]>('deck:feedback', name).then((l) => {
          const last = l[l.length - 1]
          if (last) openFeedback(last)
          else toast('No feedback yet: write it in the presenter view while you present (or practise)', 'info')
        })
        return
      }
      case 'cardLook': {
        const els = cardEls()
        if (!els.length) return toast('Select a card (a ticket, note, reference or event dragged onto the slide)', 'info')
        const i = CARD_LOOKS.indexOf(lookOf(els[0]).look as (typeof CARD_LOOKS)[number])
        const look = CARD_LOOKS[(i + 1) % CARD_LOOKS.length]
        return setCardLook(els, (w) => ({ ...w, look }))
      }
      case 'cardMono': {
        const els = cardEls()
        if (!els.length) return
        const mono = !lookOf(els[0]).mono
        return setCardLook(els, (w) => ({ ...w, mono }))
      }
      case 'zoomIn': return zoomStep(1)
      case 'zoomOut': return zoomStep(-1)
      case 'zoomFit': return zoomTo(1)
      case 'zoomSel': {
        const els = selEls()
        if (!els.length) return zoomTo(1)
        const r = bounds(els.map((el) => rotatedBounds(onSlide(rectIn(el)), rotOfEl(el))))
        const { fit, area: a } = zv.current
        const z = Math.max(1, Math.min(10, Math.min((a.w * 0.7) / (Math.max(r.w, 20) * fit), (a.h * 0.7) / (Math.max(r.h, 20) * fit))))
        const s = fit * z
        const next = panIn({ x: -(r.l + r.w / 2 - W / 2) * s, y: -(r.t + r.h / 2 - H / 2) * s }, s)
        zv.current = { ...zv.current, zoom: z, pan: next }
        setZoom(z)
        return setPan(next)
      }
      case 'corners': return setRadius(next(RADII, RADII.indexOf(imgEls()[0]?.style.borderRadius ?? '')))
      case 'border': {
        const b = borderOf(imgEls()[0])
        return setBorder(next(BORDER_W, BORDER_W.indexOf(b.w)), b.c)
      }
      case 'shadow': return toggleShadow()
      case 'replace': return void replaceImage()
      case 'source': {
        const s = selEls()[0] ? sourceOf(selEls()[0]) : null
        return s ? void goToSource(s) : toast('No source recorded for this', 'info')
      }
      case 'versions':
        if (versions) {
          setVersions(false)
          return refocus()
        }
        flush()
        return setVersions({ commit: false })
      case 'commit':
        if (versions) return histCtl.current?.('commit')
        flush()
        return setVersions({ commit: true })
      case 'histNext': case 'histPrev': case 'histView': case 'histAnimate': case 'histText': case 'histOnly': case 'histAuto': case 'histRevert': case 'histRestore':
        return histCtl.current?.(a)
    }
  }
  const runRef = useRef(run)
  runRef.current = run
  useEffect(() => {
    deckCtl.active = (a) => runRef.current(a)
    deckCtl.root = rootEl.current
  })
  // Esc: out of the text, then the selection, then the group (the global keys leave Esc to the pane)
  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key !== 'Escape') return
    if (sorterRef.current) return closeSorter()
    if (editing) return void drawnOf(editing)?.blur()
    if (tool) return setTool(null)
    if (cropRef.current) return endCrop()
    if (warnPop) return setWarnPop(null)
    if (versions) { setVersions(false); return refocus() }
    if (selRef.current.length) return setSel([])
    if (scope) {
      setSel([scope])
      setScope(null)
    }
  }

  // ---------------------------------------------------------------- paste / drop from outside
  const onPaste = (e: React.ClipboardEvent): void => {
    if (editing) return
    const img = [...e.clipboardData.files].find((f) => f.type.startsWith('image/'))
    if (img) {
      e.preventDefault()
      void img.arrayBuffer().then((b) => addImage({ bytes: new Uint8Array(b), ext: img.type.split('/')[1]?.replace('jpeg', 'jpg').replace('+xml', '') ?? 'png' }))
      return
    }
    const text = e.clipboardData.getData('text/plain')
    if (text.trim()) {
      e.preventDefault()
      if (deckClip && text === deckClip.marker) void pasteClip(deckClip)
      else addText(undefined, text.trim())
    }
  }
  /** A path from a dropped URI: file:///…, millex-file://local/…, vscode-file / vscode-remote with a Windows path. */
  const pathFromUri = (u: string): string | null => {
    const s = u.trim()
    if (s.startsWith('millex-file://local/')) return decodeURIComponent(s.slice('millex-file://local/'.length).split('?')[0])
    const m = /^(?:file|vscode-file|vscode-remote):\/\/[^/]*\/(.+)$/.exec(s)
    if (m) return decodeURIComponent(m[1]).replace(/\//g, '\\').replace(/^([a-z])%3A/i, '$1:')
    if (/^[a-z]:[\\/]/i.test(s)) return s
    return null
  }
  const onDrop = async (e: React.DragEvent): Promise<void> => {
    e.preventDefault()
    setDropHot(false)
    if (!loc) return
    const at = slidePoint(e.clientX, e.clientY)
    const dt = e.dataTransfer
    // P10.8: a row of the tray, placed where it's released
    const tid = dt.getData(TRAY_DRAG)
    if (tid) {
      const it = tray.find((x) => x.id === tid)
      return it ? placeTray(it, at) : undefined
    }
    // Shelf clips: photos link to their file; text becomes a quote with its source (P10.5.18)
    const clipId = dt.getData('text/millex-clip')
    if (clipId) {
      const c = useData.getState().data?.shelf.find((x) => x.id === clipId)
      useStore.setState({ dragging: null })
      if (c?.tag === 'IMG' && c.locator) return addImage({ path: c.locator }, at)
      if (c) return addCard(at, clipMd(c))
    }
    // P10.5.18 · a ticket, note, reference or event: its card
    const card = droppedMd(dt)
    if (card) return addCard(at, card)
    const files = [...dt.files]
    if (files.length) {
      for (const f of files) {
        if (!f.type.startsWith('image/') && !IMG_EXT.test(f.name)) continue
        const p = window.millex?.pathForFile(f)
        if (p) await addImage({ path: p }, at)
        else await addImage({ bytes: new Uint8Array(await f.arrayBuffer()), ext: f.name.split('.').pop() ?? 'png' }, at)
      }
      return
    }
    // From VS Code / a note: URIs or paths.
    const uris = (dt.getData('text/uri-list') || dt.getData('resourceurls') || '').split(/[\r\n]+|","|^\["|"\]$/).filter(Boolean)
    const plain = dt.getData('text/plain')
    for (const u of uris.length ? uris : [plain]) {
      const p = pathFromUri(u)
      if (p && IMG_EXT.test(p)) return addImage({ path: p }, at)
    }
    if (plain.trim()) addText(at, plain.trim())
  }

  // ---------------------------------------------------------------- Claude
  const askClaude = async (): Promise<void> => {
    if (!loc || !ask.trim()) return
    const ids = selRef.current
    const where = `slide ${cur + 1} (data-id="${slide?.getAttribute('data-id')}")${ids.length ? `, the selected element${ids.length > 1 ? 's' : ''} ${ids.map((i) => `data-id="${i}"`).join(', ')}` : ''}`
    const request = `In the slide deck "${loc.dir}\\index.html" (read DECK.md next to it for the conventions), looking at ${where}: ${ask.trim()}`
    // The deck's own Claude Code session: a new Claude pane the first time (your other chats are left alone), the same
    // one for follow-ups while it's open. Claude is started with the request, or gets it if it's already running.
    const s = useStore.getState()
    const open = [...L.focusPanes(s.layout.focus), ...s.layout.left, ...s.layout.right]
    let copyPane = deckClaude.get(name)
    if (!copyPane || !open.includes(copyPane)) {
      copyPane = s.newCopy('claude', 'beside', { tab: 'code' })
      deckClaude.set(name, copyPane)
    } else {
      s.setCopy(copyPane, { tab: 'code' })
      s.openPane(copyPane, 'beside')
    }
    const r = await api<string>('claude:ask', `claude-code${copySuffix(copyPane)}`, request)
    toast(r === 'started' ? 'Claude Code started in its own session with your request · the deck reloads when it edits' : 'Sent to the deck’s Claude Code session', 'ok')
    setAsk('')
  }

  // ---------------------------------------------------------------- render
  if (!loc || !doc.current) return <div className="muted" style={{ padding: 20 }}>Opening the deck…</div>
  const els = selEls()
  const first = els[0]
  const firstSrc = first ? sourceOf(first) : null
  const isImg = els.length === 1 && first?.tagName === 'IMG'
  const isLive = !!first?.hasAttribute('data-live')
  const boxes: OverlayBox[] = editing || mdEdit ? [] : els.map((el) => ({ id: el.getAttribute('data-id') ?? '', r: onSlide(rectIn(el)), rot: rotOfEl(el) }))
  const bound = boxes.length > 1 ? bounds(boxes.map((b) => rotatedBounds(b.r, b.rot))) : null
  const hoverEl = hover ? elOf(hover) : null
  const hoverBox: OverlayBox | null = hoverEl && !drag ? { id: hover!, r: onSlide(rectIn(hoverEl)), rot: rotOfEl(hoverEl) } : null
  const selVis = boxes.length ? bound ?? rotatedBounds(boxes[0].r, boxes[0].rot) : null
  const measures = alt && selVis && hoverBox && !boxes.some((b) => b.id === hoverBox.id) && !drag ? measure(selVis, rotatedBounds(hoverBox.r, hoverBox.rot)) : []
  const sizeLabel = drag?.label ?? (selVis && !drag ? `${Math.round(selVis.w)} × ${Math.round(selVis.h)}` : null)
  const scopeRect = scope && elOf(scope) ? onSlide({ ...rectIn(elOf(scope)!), l: 0, t: 0 }) : null
  /** Where an object is on the slide (inside a group: plus where the group is). */
  const elOnSlide = (el: HTMLElement): Rect => {
    let r = rectIn(el)
    for (let p = el.parentElement; p && p !== slide; p = p.parentElement) {
      const pr = rectIn(p)
      r = { ...r, l: r.l + pr.l, t: r.t + pr.t }
    }
    return r
  }
  const warns = slide
    ? [...slide.querySelectorAll<HTMLElement>('img[data-live]')].filter(missing).map((img) => ({ id: img.getAttribute('data-id') ?? '', r: elOnSlide(img), ref: img.getAttribute('data-live') ?? '' }))
    : []
  // P10.5.18 · over a card or a box with one link (selected, or under the pointer): ↗ go there, and the card's look
  const cardBar = ((): { el: HTMLElement; r: Rect; href: string | null; card: boolean } | null => {
    if (editing || mdEdit || drag || crop || tool) return null
    const el = els.length === 1 ? first! : !els.length && hoverEl ? hoverEl : null
    if (!el) return null
    const hrefs = [...new Set([...el.querySelectorAll('[data-go]')].map((a) => a.getAttribute('data-go') ?? ''))].filter(Boolean)
    const card = hasCard(el)
    if (!card && hrefs.length !== 1) return null
    return { el, r: rotatedBounds(onSlide(rectIn(el)), rotOfEl(el)), href: hrefs.length === 1 ? hrefs[0] : null, card }
  })()
  const builds = slide ? [...slide.querySelectorAll<HTMLElement>('[data-build]')].map((el) => ({ id: el.getAttribute('data-id') ?? '', r: elOnSlide(el), n: buildNo(el) })) : []
  // P10.5.5 · the box being typed in: where the editor goes, and how its text looks there (the box's own font, size,
  // colour, alignment and padding, at the stage's scale; the deck's colours for what the editor draws in them)
  const mdLook = ((): TextLook | null => {
    const el = mdEdit ? elOf(mdEdit.id) : null
    const d = mdEdit ? drawnOf(mdEdit.id) : null
    if (!el || !d) return null
    const r = onSlide(rectIn(el))
    const cs = getComputedStyle(d)
    const k = (parseFloat(d.querySelector<HTMLElement>(':scope > .mx-md')?.style.fontSize ?? '') || 100) / 100
    const px = (v: string, f = scale): string => `${(parseFloat(v) || 0) * f}px`
    const vars: Record<string, string> = { '--text': cs.color, '--code-text': cs.color }
    for (const v of ['--muted', '--accent']) if (cs.getPropertyValue(v).trim()) vars[v] = cs.getPropertyValue(v).trim()
    return {
      left: r.l * scale,
      top: r.t * scale,
      width: r.w * scale,
      height: r.h * scale,
      rot: rotOfEl(el),
      style: {
        ...vars,
        fontFamily: cs.fontFamily,
        fontSize: px(cs.fontSize, scale * k),
        fontWeight: cs.fontWeight as CSSProperties['fontWeight'],
        fontStyle: cs.fontStyle,
        color: cs.color,
        lineHeight: cs.lineHeight === 'normal' ? 'normal' : px(cs.lineHeight, scale * k),
        textAlign: cs.textAlign as CSSProperties['textAlign'],
        justifyContent: cs.justifyContent,
        padding: `${px(cs.paddingTop)} ${px(cs.paddingRight)} ${px(cs.paddingBottom)} ${px(cs.paddingLeft)}`
      }
    }
  })()
  // P10.5.6 · the format bar's text box: the one being typed in, else the first selected
  const tx = mdEdit ? elOf(mdEdit.id) : els.find(isText)
  const txDrawn = tx ? drawnOf(tx.getAttribute('data-id')) : null
  /** a colour as it shows on this deck (its theme's variables resolved) */
  const deckColour = (v: string): string => {
    const s = mainRoot.current?.querySelector('section.slide')
    if (!s) return v || '#888'
    const cs = getComputedStyle(s)
    if (!v) return cs.color
    const m = /^var\((--[\w-]+)\)$/.exec(v)
    return m ? cs.getPropertyValue(m[1]).trim() || v : v
  }
  /** any colour as it shows on this deck (its theme's variables, color-mix…), for a swatch */
  const resolveColour = (v: string): string => {
    if (!v || v === 'none') return 'transparent'
    const sl = mainRoot.current?.querySelector('section.slide')
    if (!sl) return v
    const i = document.createElement('i')
    i.style.color = v
    sl.appendChild(i)
    const c = getComputedStyle(i).color
    i.remove()
    return c
  }
  // P10.5.7–9 · what the selection's shape / line / image tools show
  const shp = els.filter((e) => isShape(e) || isConn(e))
  const shp0 = shp.find(isShape)
  const ln0 = shp.find(isConn)
  const connSel = els.length === 1 && first && isConn(first) && !isLocked(first) ? first : null
  const ends = connSel && !mdEdit ? (parsePts(connSel.getAttribute('data-p')) ?? []).map((p): Pt => {
    const o = parentAt(connSel)
    return [p[0] + o.l, p[1] + o.t]
  }) : null
  const cropView: CropView | null = crop ? { full: onSlide(crop.full), c: onSlide(crop.c), src: (drawnOf(crop.id) as HTMLImageElement | null)?.currentSrc ?? '' } : null
  const swatches = (list: { label: string; v: string }[], cur: string, set: (v: string) => void, close: () => void): ReactNode => (
    <div className="deck-swatches wide">
      {list.map((c) => (
        <button key={c.label} className={`deck-sw${c.v === 'none' ? ' none' : ''}${cur === c.v ? ' on' : ''}`} title={c.label} aria-label={c.label} style={c.v === 'none' ? undefined : { background: resolveColour(c.v) }} onClick={() => { close(); set(c.v); refocus() }} />
      ))}
    </div>
  )
  const fitPct = tx ? Math.round((parseFloat(tx.querySelector<HTMLElement>(':scope > .mx-md')?.style.fontSize ?? '') || 100)) : 100
  const tb = (a: DeckAction, icon: IconName, title: string, disabled = false, on = false): ReactNode => (
    <button className={`btn sm ghost deck-ib${on ? ' on' : ''}`} disabled={disabled} onClick={() => { run(a); refocus() }} title={`${title}${hintOf(a) ? `  (${hintOf(a)})` : ''}`} aria-label={title}>
      <Icon name={icon} size={16} />
    </button>
  )

  return (
    <div className={`deck${narrow ? ' narrow' : ''}${trayOpen && !narrow ? ' tray-open' : ''}`} data-spec-id="P10.5" onKeyDown={onKeyDown} ref={rootEl}>
      <div className="deck-bar">
        <button className="btn ghost sm" onClick={onClose} title="Back to the Outputs list"><IconText icon="back" label="Outputs" size={14} /></button>
        <strong className="deck-name" data-spec-id="P10.7" title={`Double-click to rename${hintOf('rename') ? `  (${hintOf('rename')})` : ''}`} onDoubleClick={(e) => renameDeck(name, e.currentTarget)}>{name.replace(/\.deck$/, '')}</strong>
        {narrow && (
          <span className="row-flex" style={{ gap: 2 }}>
            {tb('prevSlide', 'back', 'Previous slide')}
            <span className="muted" style={{ fontSize: 12 }}>{cur + 1} / {slides.length}</span>
            {tb('nextSlide', 'forward', 'Next slide')}
          </span>
        )}
        <span className="deck-sep" />
        {tb('undo', 'undo', 'Undo', !undo.current.length)}
        {tb('redo', 'redo', 'Redo', !redo.current.length)}
        <span className="deck-sep" />
        <span className="deck-insert" data-spec-id="P10.5.7">
          {tb('text', 'textbox', 'Add a text box (or paste text)')}
          {tb('image', 'image', 'Add an image (or drop / paste one)')}
          <Menu width={230} trigger={(o) => (
            <button className={`btn sm ghost deck-ib${tool && !isLineTool(tool) ? ' on' : ''}`} onClick={o} title="Shapes: pick one, then drag on the slide (Enter: one in the middle)" aria-label="Shapes">
              <Icon name={tool && tool !== 'arrow' ? SHAPE_MENU.find((m) => m[0] === tool)![1] : 'shapes'} size={16} />
            </button>
          )}>
            {(close) => SHAPE_MENU.map(([t, icon, label]) => (
              <div key={t} className={`menu-item${tool === t ? ' on' : ''}`} onClick={() => { close(); run(t as DeckAction); refocus() }}>
                <Icon name={icon} size={15} /> {label}
                {hintOf(t as DeckAction) && <span className="muted" style={{ marginLeft: 'auto', fontSize: 11 }}>{hintOf(t as DeckAction)}</span>}
              </div>
            ))}
          </Menu>
          {tb('arrow', 'sarrow', 'Arrow: drag on the slide; its ends stick to shapes', false, tool === 'arrow')}
          {tb('table', 'table', 'Add a table')}
          {tb('equation', 'sigma', 'Add an equation')}
          <Menu width={248} trigger={(o) => <button className="btn sm ghost deck-ib" data-menu="snap" data-spec-id="P10.5.15" onClick={o} title={`Snapshot: tickets, this week, deadlines, a note's section (frozen; ↻ refreshes)${hintOf('snap') ? `  (${hintOf('snap')})` : ''}`} aria-label="Snapshot"><Icon name="snap" size={16} /></button>}>
            {(close) => <SnapMenu close={close} onPick={(snap, asSlide) => { close(); void insertSnap(snap, asSlide); refocus() }} refsHint={hintOf('refsSlide')} onRefs={() => { close(); refsSlide() }} />}
          </Menu>
        </span>
        <span className="deck-sep" />
        <span className="row-flex" style={{ gap: 0 }} data-spec-id="P10.5.11">
          <Menu width={236} trigger={(o) => <button className="btn sm ghost deck-ib" data-menu="layout" onClick={o} title={`Layouts: this slide, or a new one${hintOf('layout') ? `  (${hintOf('layout')})` : ''}`} aria-label="Layout"><Icon name="layout" size={16} /></button>}>
            {(close) => (
              <div className="deck-layouts">
                <div className="grp">This slide</div>
                <div className="deck-layrow">
                  {LAYOUTS.map((l) => (
                    <button key={l.id} className={`deck-lay${slide && (layoutOf(slide) ?? 'blank') === l.id ? ' on' : ''}`} title={l.label} aria-label={l.label} onClick={() => { close(); setLayout(l.id); refocus() }}><LayoutGlyph id={l.id} /></button>
                  ))}
                </div>
                <div className="grp">New slide</div>
                <div className="deck-layrow">
                  {LAYOUTS.map((l) => (
                    <button key={l.id} className="deck-lay" title={l.label} aria-label={`New slide: ${l.label}`} onClick={() => { close(); addSlide(l.id); refocus() }}><LayoutGlyph id={l.id} /></button>
                  ))}
                  <button className="deck-lay" title={`References: the papers cited in the deck${hintOf('refsSlide') ? `  (${hintOf('refsSlide')})` : ''}`} aria-label="References slide" onClick={() => { close(); refsSlide(); refocus() }}><Icon name="book" size={18} /></button>
                </div>
              </div>
            )}
          </Menu>
          <Menu width={300} trigger={(o) => <button className="btn sm ghost deck-ib" data-menu="theme" onClick={o} title={`Theme: colours, fonts, footer, logo${hintOf('theme') ? `  (${hintOf('theme')})` : ''}`} aria-label="Theme"><Icon name="palette" size={16} /></button>}>
            {() => doc.current && (
              <ThemeMenu
                doc={doc.current}
                apply={(f) => { if (!doc.current) return; checkpoint(); f(doc.current); changed() }}
                pickLogo={async () => {
                  const f = await api<string | null>('deck:pickImage')
                  if (!f) return null
                  const r = await api<{ src: string }>('deck:image', name, { path: f }, false)
                  return r.src
                }}
              />
            )}
          </Menu>
          {tb('hideSlide', 'eyeOff', slide?.hasAttribute('data-hidden') ? 'Hidden slide: show it again' : 'Hide the slide (skipped when presenting)', false, !!slide?.hasAttribute('data-hidden'))}
          {tb('sorter', 'slides', 'Slide sorter', false, sorter)}
        </span>
        <span className="grow" />
        {!narrow && (
          <button className={`btn sm ghost deck-ib deck-tray-btn${trayOpen ? ' on' : ''}`} data-spec-id="P10.8" onClick={() => { run('tray'); refocus() }} title={`Tray: what you gathered for this deck with Add to deck… (right-click, or leader o a, anywhere)${hintOf('tray') ? `  (${hintOf('tray')})` : ''}`}>
            <Icon name="tray" size={16} />
            {tray.length > 0 && <span className="deck-badge">{tray.length}</span>}
          </button>
        )}
        {tb('versions', 'clock', 'History: compare versions, commit')}
        <button
          className="btn sm"
          data-spec-id="P10.6"
          title="Make a Stage talk from these slides: each slide becomes a place on one canvas with a beat, so you can zoom, build, cut and script it (this deck stays as it is)"
          onClick={async () => {
            const n = await api<string>('stage:fromSlides', name)
            useStore.getState().setPane('outputs', { sel: n, deck: n })
            toast('A talk made from the slides · each slide is a frame on the canvas with its own beat', 'ok')
          }}
        >
          → Talk
        </button>
        <FeedbackLink name={name} hint={hintOf('feedback')} narrow={narrow} />
        <PresentButtons name={name} run={run} hintOf={hintOf} narrow={narrow} />
        <Menu align="right" width={260} trigger={(o) => <button className="btn sm" title="Export" onClick={o}><IconText icon="export" label="Export" size={13} /> ▾</button>}>
          {(close) => (
            <>
              <div className="menu-item" onClick={async () => { close(); const p = await api<string>('deck:exportHtml', name); toast(`One self-contained file · ${p.split(/[\\/]/).pop()}`, 'ok') }}>Single HTML file (images inside)</div>
              <div className="menu-item" onClick={async () => { close(); const p = await api<string | null>('deck:exportFolder', name); if (p) toast(`Folder copy (live images frozen) · ${p}`, 'ok') }}>Folder copy, to work on elsewhere…</div>
              <div className="menu-item" onClick={async () => { close(); toast('Building the PDF…', 'info'); const p = await api<string>('deck:pdf', name); toast(`PDF · ${p.split(/[\\/]/).pop()}`, 'ok') }}>PDF</div>
              <div className="menu-item" onClick={async () => { close(); const u = await api<string>('deck:url', name); void api('clipboard:write', u); toast(`Copied ${u}`, 'ok') }}>Copy the local URL</div>
              <div className="menu-item" onClick={() => { close(); void api('deck:folder', name) }}>Open the deck folder</div>
            </>
          )}
        </Menu>
      </div>
      <div className="deck-bar deck-bar2">
        {els.length > 0 && (
          <>
            {(() => {
              const btns = (
                <>
                  {tb('alignLeft', 'alL', els.length === 1 ? 'Align left (to the slide)' : 'Align left')}
                  {tb('alignCentre', 'alC', 'Align centres')}
                  {tb('alignRight', 'alR', 'Align right')}
                  {tb('alignTop', 'alT', 'Align top')}
                  {tb('alignMiddle', 'alM', 'Align middles')}
                  {tb('alignBottom', 'alB', 'Align bottom')}
                  {els.length > 2 && tb('distH', 'distH', 'Distribute horizontally')}
                  {els.length > 2 && tb('distV', 'distV', 'Distribute vertically')}
                </>
              )
              // with text selected the text's format needs the room: aligning the objects folds into one button
              return tx ? (
                <Menu width={els.length > 2 ? 250 : 190} trigger={(o) => <button className="btn sm ghost deck-ib" data-spec-id="P10.5.2" onClick={o} title="Align" aria-label="Align"><Icon name="alL" size={16} /></button>}>
                  {(close) => <div className="deck-menurow" onClick={close}>{btns}</div>}
                </Menu>
              ) : (
                <span data-spec-id="P10.5.2" className="row-flex" style={{ gap: 0 }}>{btns}</span>
              )
            })()}
            <span className="deck-sep" />
            {tb('front', 'front', 'Bring to front')}
            {tb('back', 'backward', 'Send to back')}
            {els.length > 1 ? tb('group', 'group', 'Group') : first && isGroup(first) ? tb('ungroup', 'ungroup', 'Ungroup') : null}
            {tb('lock', 'lock', 'Lock')}
            {firstSrc && els.length === 1 && <SourceButton s={firstSrc} hint={hintOf('source')} img={first?.tagName === 'IMG' ? ((drawnOf(first.getAttribute('data-id')) as HTMLImageElement | null)?.currentSrc ?? undefined) : undefined} />}
            {shp.length > 0 && (
              <span className="row-flex" style={{ gap: 0 }} data-spec-id={ln0 && !shp0 ? 'P10.5.8' : 'P10.5.7'}>
                <span className="deck-sep" />
                {shp0 && (
                  <Menu width={200} trigger={(o) => (
                    <button className="btn sm ghost deck-ib" onClick={o} title={`Fill${hintOf('fill') ? `  (${hintOf('fill')} next)` : ''}`} aria-label="Fill" style={{ boxShadow: `inset 0 -3px 0 ${resolveColour(cssVar(shp0, '--fill'))}` }}>
                      <Icon name="fill" size={16} />
                    </button>
                  )}>
                    {(close) => swatches(FILLS, cssVar(shp0, '--fill'), setFill, close)}
                  </Menu>
                )}
                <Menu width={200} trigger={(o) => (
                  <button className="btn sm ghost deck-ib" onClick={o} title={`Outline: colour, width, dashes${hintOf('stroke') ? `  (${hintOf('stroke')} next colour)` : ''}`} aria-label="Outline" style={{ boxShadow: `inset 0 -3px 0 ${resolveColour(cssVar(shp[0], '--stroke'))}` }}>
                    <Icon name="stroke" size={16} />
                  </button>
                )}>
                  {(close) => (
                    <div>
                      {swatches(STROKES, cssVar(shp[0], '--stroke'), setStroke, close)}
                      <div className="deck-menurow" title={`Width  (${hintOf('width') ?? ''} next)`}>
                        {WIDTHS.map((w) => (
                          <button key={w} className={`btn sm ghost deck-sp${swOf(shp[0]) === w ? ' on' : ''}`} onClick={() => setWidth(w)}>{w}</button>
                        ))}
                      </div>
                      <div className="deck-menurow" title={`Dashes  (${hintOf('dash') ?? ''} next)`}>
                        {DASHES.map((d) => (
                          <button key={d || 'solid'} className={`btn sm ghost deck-line-opt${dashOf(shp[0]) === d ? ' on' : ''}`} onClick={() => setDash(d)} aria-label={d || 'solid'}>{lineSvg(d)}</button>
                        ))}
                      </div>
                    </div>
                  )}
                </Menu>
                {ln0 && (
                  <Menu width={190} trigger={(o) => <button className="btn sm ghost deck-ib" onClick={o} title={`Arrowheads${hintOf('heads') ? `  (${hintOf('heads')} next)` : ''}`} aria-label="Arrowheads"><Icon name="heads" size={16} /></button>}>
                    {(close) => (
                      <div className="deck-menurow" onClick={close}>
                        {HEADS.map((h) => (
                          <button key={h} className={`btn sm ghost deck-line-opt${headsOf(ln0) === h ? ' on' : ''}`} onClick={() => setHeads(h)} aria-label={h}>{lineSvg('', h)}</button>
                        ))}
                      </div>
                    )}
                  </Menu>
                )}
                {ln0 && tb('route', routeOf(ln0) === 'elbow' ? 'elbow' : 'sline', routeOf(ln0) === 'elbow' ? 'Elbow (click: straight)' : 'Straight (click: elbow)', false, routeOf(ln0) === 'elbow')}
              </span>
            )}
            {isImg && first && (
              <span className="row-flex" style={{ gap: 0 }} data-spec-id="P10.5.9">
                <span className="deck-sep" />
                {tb('crop', 'crop', crop ? 'Done cropping' : 'Crop (or double-click the picture)', false, !!crop)}
                <Menu width={200} trigger={(o) => <button className={`btn sm ghost deck-ib${first.style.borderRadius ? ' on' : ''}`} onClick={o} title={`Round corners${hintOf('corners') ? `  (${hintOf('corners')} next)` : ''}`} aria-label="Round corners"><Icon name="corners" size={16} /></button>}>
                  {(close) => (
                    <div className="deck-menurow" onClick={close}>
                      {RADII.map((r) => (
                        <button key={r || '0'} className={`btn sm ghost deck-sp${(first.style.borderRadius || '') === r ? ' on' : ''}`} onClick={() => setRadius(r)}>{r ? r.replace('px', '') : '0'}</button>
                      ))}
                    </div>
                  )}
                </Menu>
                <Menu width={200} trigger={(o) => <button className={`btn sm ghost deck-ib${borderOf(first).w ? ' on' : ''}`} onClick={o} title={`Border${hintOf('border') ? `  (${hintOf('border')} next)` : ''}`} aria-label="Border"><Icon name="border" size={16} /></button>}>
                  {(close) => (
                    <div>
                      <div className="deck-menurow">
                        {BORDER_W.map((w) => (
                          <button key={w} className={`btn sm ghost deck-sp${borderOf(first).w === w ? ' on' : ''}`} onClick={() => setBorder(w, borderOf(first).c)}>{w}</button>
                        ))}
                      </div>
                      {swatches(STROKES.filter((c) => c.v !== 'none'), borderOf(first).c, (c) => setBorder(borderOf(first).w || 4, c), close)}
                    </div>
                  )}
                </Menu>
                {tb('shadow', 'shadow', 'Shadow', false, !!first.style.boxShadow)}
                {tb('replace', 'replace', 'Replace image… (keeps its place and size)')}
              </span>
            )}
            {tx && (
              <span className="row-flex deck-fmt" data-spec-id="P10.5.6">
                <span className="deck-sep" />
                <Menu width={150} trigger={(o) => <button className="btn sm ghost deck-ib" onClick={o} title={`Font${hintOf('font') ? `  (${hintOf('font')} next)` : ''}`} aria-label="Font"><Icon name="font" size={16} /></button>}>
                  {(close) => FONTS.map((f) => (
                    <div key={f.label} className={`menu-item${cssNorm('font-family', f.v) === tx.style.fontFamily ? ' on' : ''}`} style={{ fontFamily: f.v || undefined }} onClick={() => { close(); setFont(f.v); refocus() }}>{f.label}</div>
                  ))}
                </Menu>
                <button className="btn sm ghost deck-ib" onClick={() => { run('smaller'); refocus() }} title={`Smaller text  (${hintOf('smaller') ?? ''})`} aria-label="Smaller text">A−</button>
                <input
                  key={`${tx.getAttribute('data-id')}-${ver}`}
                  className="fld deck-fsize"
                  defaultValue={txDrawn ? Math.round(parseFloat(getComputedStyle(txDrawn).fontSize)) : 44}
                  title="Text size (px on the 1920 × 1080 slide)"
                  aria-label="Text size"
                  onFocus={(e) => e.currentTarget.select()}
                  onKeyDown={(e) => {
                    e.stopPropagation()
                    if (e.key === 'Enter' && Number(e.currentTarget.value) > 0) { setSize(Number(e.currentTarget.value)); refocus() }
                    if (e.key === 'Escape') refocus()
                  }}
                />
                <button className="btn sm ghost deck-ib" onClick={() => { run('bigger'); refocus() }} title={`Bigger text  (${hintOf('bigger') ?? ''})`} aria-label="Bigger text">A+</button>
                <Menu width={176} trigger={(o) => (
                  <button className="btn sm ghost deck-ib deck-colour" onClick={o} title={`Colour${hintOf('colour') ? `  (${hintOf('colour')} next)` : ''}`} aria-label="Colour">
                    <span style={{ borderBottomColor: txDrawn ? getComputedStyle(txDrawn).color : undefined }}>A</span>
                  </button>
                )}>
                  {(close) => (
                    <div className="deck-swatches">
                      {COLOURS.map((c) => (
                        <button key={c.label} className={`deck-sw${cssNorm('color', c.v) === tx.style.color ? ' on' : ''}`} title={c.v ? c.label : 'Theme'} aria-label={c.label} style={{ background: deckColour(c.v) }} onClick={() => { close(); setColour(c.v); refocus() }} />
                      ))}
                    </div>
                  )}
                </Menu>
                {(() => {
                  const al = tx.style.textAlign || 'left'
                  const an = anchorOf(tx)
                  const sp = spacingOf(tx)
                  const icon: IconName = al === 'center' ? 'alignc' : al === 'right' ? 'alignr' : al === 'justify' ? 'alignj' : 'alignl'
                  return (
                    <Menu width={196} trigger={(o) => <button className="btn sm ghost deck-ib" onClick={o} title="Paragraph: alignment, where in the box, line spacing" aria-label="Paragraph"><Icon name={icon} size={16} /></button>}>
                      {() => (
                        <div className="deck-para">
                          <div className="deck-menurow">
                            {tb('textLeft', 'alignl', 'Align text left', false, al === 'left' || al === 'start')}
                            {tb('textCentre', 'alignc', 'Centre text', false, al === 'center')}
                            {tb('textRight', 'alignr', 'Align text right', false, al === 'right')}
                            {tb('textJustify', 'alignj', 'Justify text', false, al === 'justify')}
                          </div>
                          <div className="deck-menurow" title={`Where the text sits in the box  (${hintOf('anchor') ?? ''} next)`}>
                            {(['', 'center', 'flex-end'] as const).map((v) => (
                              <button key={v} className={`btn sm ghost deck-ib${an === v ? ' on' : ''}`} title={v === 'center' ? 'Middle of the box' : v ? 'Bottom of the box' : 'Top of the box'} onClick={() => setAnchor(v)}>
                                <Icon name={v === 'center' ? 'vmid' : v ? 'vbot' : 'vtop'} size={16} />
                              </button>
                            ))}
                          </div>
                          <div className="deck-menurow" title={`Line spacing  (${hintOf('spacing') ?? ''} next)`}>
                            <Icon name="lineh" size={15} />
                            {SPACING.map((v) => (
                              <button key={v} className={`btn sm ghost deck-sp${sp === v ? ' on' : ''}`} onClick={() => setSpacing(v)}>{v}</button>
                            ))}
                          </div>
                        </div>
                      )}
                    </Menu>
                  )
                })()}
                {isMdBox(tx) ? (
                  <button className={`btn sm ghost deck-ib deck-fit${tx.hasAttribute('data-fit') ? ' on' : ''}`} onClick={() => { run('fit'); refocus() }} title={`Shrink to fit: ${tx.hasAttribute('data-fit') ? `on${fitPct < 100 ? `, the text is at ${fitPct}%` : ''}` : 'off'}  (${hintOf('fit') ?? ''})`} aria-label="Shrink to fit">
                    <Icon name="fit" size={16} />
                    {tx.hasAttribute('data-fit') && fitPct < 100 && <span className="deck-pct">{fitPct}%</span>}
                  </button>
                ) : (
                  tb('toMd', 'notepad', 'Make it markdown: edited like a note (maths, lists, citations)')
                )}
              </span>
            )}
            {isImg && (
              <button className={`btn sm${isLive ? ' on' : ''}`} data-spec-id="P10.5.10" onClick={() => void toggleLive()} title={isLive ? 'Live: shows the file as it is now. Click to freeze (copy it into the deck)' : 'Frozen copy. Click to follow the original file again'}>
                {isLive ? '↻ Live' : '❄ Frozen'}
              </button>
            )}
            {tb('delete', 'bin', 'Delete')}
            <span className="deck-sep" />
          </>
        )}
        <input
          className="fld deck-ask"
          placeholder={els.length ? 'Ask Claude about this…' : 'Ask Claude about this slide…'}
          value={ask}
          onChange={(e) => setAsk(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Enter') void askClaude()
          }}
        />
      </div>

      <div className="deck-body">
        {!narrow && !sorter && (
          <Thumbs
            thumbs={thumbs}
            cur={cur}
            css={css}
            onGo={goSlide}
            onMove={moveSlide}
            menu={slideMenu}
            onAdd={() => { addSlide(); refocus() }}
            focusRef={(el) => (thumbsEl.current = el)}
            secEdit={secEdit}
            onSection={(i, label) => {
              setSecEdit(null)
              if (slides[i] && label !== slides[i].getAttribute('data-section')) setSection(slides[i], label)
              refocus()
            }}
            onSecEdit={setSecEdit}
            // with the tray open the strip is 132 px (deck.css): the slides drawn to fit it
            scale={trayOpen ? (132 - 18) / 1920 : 0.092}
          />
        )}
        {!narrow && !sorter && trayOpen && loc && (
          <Tray name={name} origin={loc.origin} items={tray} onMakeSlide={(it) => void makeSlideFrom(it)} onRemove={(it) => void removeTray(it)} onClearUsed={() => void clearUsed()} />
        )}

        {sorter && (
          <Sorter
            thumbs={thumbs}
            css={css}
            sel={sortSel}
            onSel={(ids) => {
              setSortSel(ids)
              const i = thumbs.findIndex((t) => t.id === ids[ids.length - 1])
              if (i >= 0) setCur(i)
            }}
            onOpen={(i) => closeSorter(i)}
            onMove={moveSlides}
            menu={sortMenu}
            onCols={setSortCols}
            focusRef={(el) => (sorterEl.current = el)}
          />
        )}
        <div className="deck-col" style={sorter ? { display: 'none' } : undefined}>
        <div
          ref={wrap}
          className={`deck-stage-wrap${dropHot ? ' drop' : ''}${panning ? ` pan-${panning}` : ''}`}
          tabIndex={0}
          onPointerDownCapture={startPan}
          onAuxClick={(e) => e.button === 1 && e.preventDefault()}
          onPaste={onPaste}
          onDragOver={(e) => {
            e.preventDefault()
            setDropHot(true)
          }}
          onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDropHot(false)}
          onDrop={(e) => void onDrop(e)}
        >
          <div
            ref={stage}
            className={`deck-stage${tool ? ' drawing' : ''}`}
            style={pan.x || pan.y ? { transform: `translate(${pan.x}px, ${pan.y}px)` } : undefined}
            onPointerDown={onPointerDown}
            onPointerMove={onHoverMove}
            onPointerLeave={() => setHover(null)}
            onDoubleClick={onDoubleClick}
            onContextMenu={onContextMenu}
            // a press on an image moves it (onPointerDown); the browser's own image drag would also start, and its drop
            // (the picture's file and address) landed here as a second copy of the image
            // (selected text in the box being edited still drags)
            onDragStart={(e) => {
              const n = e.nativeEvent.composedPath()[0] as Node | undefined
              const el = n instanceof Element ? n : n?.parentElement
              if (!el?.closest('[contenteditable="true"]')) e.preventDefault()
            }}
          >
            {slide && <SlideView html={mainHtml} css={`${css}\n${EDIT_CSS}`} scale={scale} editable onRoot={(r) => (mainRoot.current = r)} />}
            <Overlay
              scale={scale}
              boxes={boxes}
              bound={bound}
              hover={hoverBox}
              guides={drag?.guides ?? []}
              gaps={drag?.gaps ?? []}
              measures={measures}
              marquee={drag?.marquee ?? null}
              label={sizeLabel}
              badge={isImg && !(first && missing(first)) ? { text: isLive ? '↻ LIVE' : '❄ FROZEN', live: isLive } : null}
              scope={scopeRect}
              warns={editing ? [] : warns}
              builds={editing || versions ? [] : builds}
              onHandle={startResize}
              onRotate={startRotate}
              ends={ends}
              endKinds={connSel ? [endKindOf(connSel, 0), endKindOf(connSel, 1)] : []}
              onEnd={startEnd}
              onEndMenu={endMenu}
              anchors={drag?.anchors ?? []}
              hot={drag?.hot ?? null}
              pin={!!drag?.pin}
              hint={drag?.hint ?? null}
              crop={cropView}
              onCrop={startCrop}
              onWarn={(e, id) => {
                const w = warns.find((x) => x.id === id)
                if (!w) return
                setSel([id])
                const pop = { id, ref: w.ref, x: e.clientX, y: e.clientY, found: null as string[] | null }
                setWarnPop(pop)
                const file = w.ref.split('/').pop() ?? ''
                void api<string[]>('deck:findByName', file).then((found) => setWarnPop((p) => (p && p.id === id ? { ...p, found } : p)))
              }}
            />
            {mdEdit && mdLook && <TextEditor key={mdEdit.id} md={mdEdit.md} look={mdLook} selectAll={mdEdit.all} caret={mdEdit.caret} onChange={(v) => void (mdVal.current = v)} onDone={commitMd} />}
            {!editing && !mdEdit && slide && [...slide.querySelectorAll<HTMLElement>(':scope > [data-snap]')].map((el) => {
              const r = elOnSlide(el)
              const at = el.getAttribute('data-snap-at')
              return (
                <div key={el.getAttribute('data-id')} className="deck-snapat" data-spec-id="P10.5.15" style={{ left: r.l * scale, top: (r.t + r.h) * scale + 4 }} onPointerDown={(e) => e.stopPropagation()}>
                  <span title="A snapshot: frozen when it was made">{at ? `as of ${fmtDay(at).replace(/ \d{4}$/, '')}` : 'snapshot'}</span>
                  <button onClick={() => void refreshSnaps([el])} title={`Refresh from the source${hintOf('snapRefresh') ? `  (${hintOf('snapRefresh')})` : ''}`} aria-label="Refresh"><Icon name="reload" size={12} /></button>
                </div>
              )
            })}
            {cardBar && (
              <div
                className="deck-cardbar"
                data-spec-id="P10.5.18"
                style={{ left: (cardBar.r.l + cardBar.r.w) * scale, top: cardBar.r.t * scale }}
                onPointerDown={(e) => e.stopPropagation()}
                onPointerMove={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
              >
                {cardBar.href && (
                  <button className="deck-cardgo" onClick={() => followLink(cardBar.href!)} title={`Go to ${placeLabel(cardBar.href)} (Ctrl+click)`}>
                    <Icon name="link" size={13} />
                  </button>
                )}
                {cardBar.card && (
                  <>
                    {CARD_LOOKS.map((v) => (
                      <button key={v || 'auto'} className={`deck-cardlook look-${v || 'auto'}${lookOf(cardBar.el).look === v ? ' on' : ''}`} onClick={() => setCardLook([cardBar.el], (w) => ({ ...w, look: v }))} title={{ '': 'As the slide', light: 'Light', dark: 'Dark', clear: 'See-through' }[v]} />
                    ))}
                    <button className={`deck-cardlook look-mono${lookOf(cardBar.el).mono ? ' on' : ''}`} onClick={() => setCardLook([cardBar.el], (w) => ({ ...w, mono: !w.mono }))} title={`Black & white${hintOf('cardMono') ? `  (${hintOf('cardMono')})` : ''}`} />
                  </>
                )}
              </div>
            )}
          </div>
          {zoom > 1 && (
            <button className="deck-zoom" data-spec-id="P10.5.19" title={`Fit the slide (${hintOf('zoomFit')})`} onClick={() => zoomTo(1)} onPointerDown={(e) => e.stopPropagation()}>
              {Math.round(zoom * 100)}%
            </button>
          )}
          {warnPop && (
            <div className="deck-warnpop" style={{ left: Math.max(4, Math.min(warnPop.x, (rootEl.current?.getBoundingClientRect().right ?? innerWidth) - 272)), top: warnPop.y + 12 }} data-spec-id="P10.5.10" onPointerDown={(e) => e.stopPropagation()}>
              <div className="deck-warnpop-head">File deleted: {warnPop.ref.split(':').slice(1).join(':')}</div>
              {warnPop.found === null && <div className="muted" style={{ fontSize: 11, padding: '2px 10px' }}>Looking for it…</div>}
              {warnPop.found?.map((p) => (
                <div key={p} className="menu-item" title={p} onClick={() => void relink(warnPop.id, p)}>
                  <Icon name="link" size={13} /> {p.length > 60 ? `…${p.slice(-58)}` : p}
                </div>
              ))}
              <div className="menu-item" onClick={async () => { const f = await api<string | null>('deck:pickImage'); if (f) void relink(warnPop.id, f) }}>
                <Icon name="folder" size={13} /> Relink…
              </div>
              <div
                className={`menu-item${elOf(warnPop.id)?.getAttribute('data-good') ? '' : ' disabled'}`}
                onClick={() => {
                  if (!elOf(warnPop.id)?.getAttribute('data-good')) return
                  setWarnPop(null)
                  void toggleLive()
                }}
              >
                <Icon name="pin" size={13} /> Freeze as is
              </div>
              <div className="menu-item danger" onClick={() => { setWarnPop(null); remove() }}>
                <Icon name="bin" size={13} /> Remove
              </div>
            </div>
          )}
        </div>
        {!narrow && slide && (
          <SpeakerNotes
            key={slide.getAttribute('data-id') ?? cur}
            md={notesMdOf(slide)}
            open={notesOpen}
            hint={hintOf('notes')}
            onToggle={() => setNotesOpen((o) => !o)}
            onFocus={() => (notesDirty.current = false)}
            onCommit={((id) => (md: string) => commitNotes(id, md))(slide.getAttribute('data-id') ?? '')}
            onEsc={refocus}
          />
        )}
        </div>
      </div>
      {versions && loc && (
        <DeckHistory
          name={name}
          base={loc.base}
          origin={loc.origin}
          nowHtml={() => (doc.current ? serialize(doc.current) : '')}
          nowVer={ver}
          ctl={histCtl}
          commitFirst={versions.commit}
          onClose={() => { setVersions(false); refocus() }}
          onApply={(html, said, whole) => {
            checkpoint()
            restore(html)
            // connectors follow the objects brought back (a revert can put back one end and not the other)
            if (doc.current) for (const c of doc.current.querySelectorAll<HTMLElement>('.conn')) layoutConn(c, finder(c))
            if (whole) {
              if (saveT.current) clearTimeout(saveT.current)
              saveT.current = null
              void write({ snapshot: true })
            }
            toast(`${said} · Ctrl+Z goes back`, 'ok')
          }}
        />
      )}
    </div>
  )
}
