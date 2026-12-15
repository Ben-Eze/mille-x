// D1.3 · The iPad reader, laid out like a notes app (fewer buttons): a tool row with the current tool's colours and
// sizes beside it; tap the tool in use again to put it down (then the Pencil scrolls, as a finger does). Pen (four
// colours you set, solid or dashed, thickness; straight lines and arrows), highlighter (colour, size), eraser, lasso
// (rectangle or freeform: cut, copy, duplicate, colour, delete, move, and Transform: scale from the corners or one
// side, turn with 45° snaps, mirror; line thickness along or kept), text boxes, search, and Maths › Graph mode: points, edges (tap two nodes, or drag between them;
// empty space makes a node, as Fusion's lines do), move (edges follow), labels ($maths$), colour, Tidy. Hold the pen
// still for a moment at the end of a stroke and it becomes a straight line. Pages (the page icon): a blank or lined
// page before or after the one in view, or split the page where you tap and set a strip of paper into it, its height
// dragged with the arrows (notes where there's no room, without a whole page). Blank, lined or squared pages also
// from the page slider.
//
// One finger scrolls; two fingers pinch and pan together (the pages are transformed during the gesture and redrawn
// sharp when it ends); the Pencil draws. Ink and page objects sync as operations merged by id (DS.2) and are drawn
// the same on the laptop (components/AnnLayer.tsx).
//
// Drawing has to keep up with the Pencil (a dedicated notes app is the bar): its samples are cleaned as they come
// (shared/penInput.ts), and the stroke being drawn (the eraser's ring, the lasso) is painted straight into the
// page's own live SVG, with no React render at all until the pen lifts. The line is drawn a little ahead, to where
// the nib is going (less on small, squiggly writing).
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
// The compatibility build: iPad Safari lacks some of what the modern build expects, and fails without a word.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { AnnObject, Highlight, InkPoint, InkStroke } from '@shared/types'
import { enterFine, fineActive, fineOn, leaveFine, setFine } from './fine'
import { GRAPH_SIZES, bounds, cluster, dist, duplicated, edgeAt, isStrip, lassoSelect, newPageKey, pageLayout, mapXY, moved, newId, nodeAt, pageOrder, rectPoly, scaleAbout, snap45, tidy, transformed, turnAbout, type Affine, type Edge, type Inserted, type Node, type Selection } from '@shared/graph'
import { AnnShapes, Paper, baseHeight, paintLive, type LivePaint } from '@/components/AnnLayer'
import { PenFilter, settle, type RawSample } from '@shared/penInput'
import { ARROW_HEAD, INK_BASE_WIDTH, arrowArm, strokeWidth } from '@shared/ink'
import { charAt, matchRects, search, textIndex, wordsBetween, type Match, type PageText } from '../panes/reader/find'
import { mergeRects, padBlock } from '../panes/reader/highlights'
import { chapters as readChapters, type Chapter } from '../panes/reader/outline'
import { CHAPTER_AT, PageScrubber } from '@/components/PageScrubber'
import { fetchCached, headers, pdfUrl, reportError, send, useCmp, type InkOp } from './state'
import { I, Sheet, SyncDot } from './ui'
import { HOLD_MS as TRACK_HOLD_MS, startTrack, stopTrack, updateTrack, useTrack } from './track'
import type { TrackView } from '@shared/companion'
import { READER_ICONS, type ReaderIcon, type ReaderIconName } from './readerIcons'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

type Tool = 'pen' | 'highlighter' | 'eraser' | 'lasso' | 'text' | 'laser'
/** D1.3 laser: a red dot under the Pencil, or a red line behind it; it fades once the Pencil lifts (the line waits a
 *  moment first, and comes back whole if the Pencil goes down again before it's gone). Nothing is kept. */
const LASER_HOLD = 450
const LASER_FADE = 500
type GraphTool = 'point' | 'edge' | 'move' | 'label' | 'paint' | 'delete'
type XY = [number, number]
const ZOOM_MIN = 0.6
const ZOOM_MAX = 4
const GAP = 18
const PAD = 20
const HOLD_MS = 700
/** A text highlight (the laptop's, or one made here with the highlighter on text) */
type Hl = Pick<Highlight, 'id' | 'page' | 'rects' | 'colour'> & Partial<Highlight>
/** One undoable change: each stroke/object/highlight before and after (null = didn't exist / removed). */
interface Change {
  s: [InkStroke | null, InkStroke | null][]
  o: [AnnObject | null, AnnObject | null][]
  h?: [Hl | null, Hl | null][]
}
interface Pinch {
  d0: number
  m0: XY
  q: XY
  z0: number
  k: number
  m: XY
}
/** How the stroke being drawn looks (fixed when the pen lands). */
interface InkStyle {
  tool: 'pen' | 'highlighter'
  colour: string
  width: number
  dash?: true
  arrow?: 'end' | 'both'
  head?: number
}
/** What's being drawn or dragged right now, on one page. Ink, the eraser and the lasso are painted straight into
 *  the page's live SVG (PAINTED); the rest redraw the page through React (things move). */
type Live =
  | { page: number; kind: 'ink'; points: InkPoint[]; straight?: boolean; style: InkStyle; ahead?: InkPoint[] }
  | { page: number; kind: 'lasso'; poly: XY[]; rect?: XY }
  | { page: number; kind: 'move'; from: XY; d: XY }
  | { page: number; kind: 'node'; id: string; d: XY; from: XY }
  | { page: number; kind: 'edge'; from: XY; to: XY; a: string | null }
  | { page: number; kind: 'eraser'; at: XY; r: number }
  | { page: number; kind: 'laser'; at: XY; trail: [number, number][][] | null }
  /** the selection being scaled, turned or mirrored (square page units, see shared/graph.ts Affine) */
  | { page: number; kind: 'xform'; m: Affine; turn?: number }
  /** the highlighter on text: the words from the character it landed on to the one it's on now */
  | { page: number; kind: 'texthl'; a: number; b: number; rects: [number, number, number, number][]; colour: string; from: XY; moved: boolean }
const PAINTED = new Set<Live['kind']>(['ink', 'eraser', 'lasso', 'laser'])
/** A page's live painter: what to paint, or 'commit' (the stroke is being saved: clear once it's drawn below). */
type Painter = (what: LivePaint | null | 'commit') => void
const livePaint = (l: Live): LivePaint | null =>
  l.kind === 'ink'
    ? { kind: 'stroke', s: { ...l.style, points: l.ahead?.length && !l.straight ? [...l.points, ...l.ahead] : l.points, shape: l.straight ? 'line' : undefined, v: 2 } }
    : l.kind === 'eraser'
      ? { kind: 'ring', x: l.at[0], y: l.at[1], r: l.r }
      : l.kind === 'lasso'
        ? { kind: 'lasso', poly: l.poly, open: !l.rect }
        : l.kind === 'laser'
          ? { kind: 'laser', x: l.at[0], y: l.at[1], trail: l.trail ?? undefined }
          : null

const load = <T,>(k: string, d: T): T => {
  try {
    return (JSON.parse(localStorage.getItem(k) ?? 'null') as T) ?? d
  } catch {
    return d
  }
}
const save = (k: string, v: unknown): void => {
  try {
    localStorage.setItem(k, JSON.stringify(v))
  } catch {
    /* private window */
  }
}
const clampZoom = (z: number): number => Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z))
const r2 = (v: number): number => Math.round(v * 100) / 100
const r4 = (v: number): number => Math.round(v * 10000) / 10000
const pathLen = (pts: InkPoint[]): number => pts.reduce((a, p, i) => (i ? a + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0)

/** DS.2 · the laptop's drawings with this iPad's changes that haven't reached it yet laid over (as the laptop will
 *  merge them: by id; a removed node takes its edges) */
function withPending(ink: InkStroke[], objects: AnnObject[], ops: InkOp[], hls: Hl[] = []): { ink: InkStroke[]; objects: AnnObject[]; hls: Hl[] } {
  const merge = <T extends { id: string }>(cur: T[], put: T[] = [], drop: string[] = []): T[] => {
    const gone = new Set(drop)
    const next = new Map(put.filter((x) => !gone.has(x.id)).map((x) => [x.id, x]))
    const had = new Set(cur.map((x) => x.id))
    return [...cur.filter((x) => !gone.has(x.id)).map((x) => next.get(x.id) ?? x), ...[...next.values()].filter((x) => !had.has(x.id))]
  }
  for (const op of ops) {
    ink = merge(ink, op.add, op.erase)
    objects = merge(objects, op.upsert, op.remove)
    hls = merge(hls, op.hlAdd, op.hlRemove)
  }
  const nodes = new Set(objects.filter((o) => o.kind === 'node').map((o) => o.id))
  return { ink, objects: objects.filter((o) => o.kind !== 'edge' || (nodes.has(o.from) && nodes.has(o.to))), hls }
}
/** the same list (same ids, same objects in order), so a refresh that changes nothing doesn't redraw */
const same = <T extends { id: string }>(a: T[], b: T[]): boolean => a.length === b.length && a.every((x, i) => x.id === b[i].id && JSON.stringify(x) === JSON.stringify(b[i]))

// D1.7 · a place in the paper, the same on both screens: the page and how far down it, at the reading line (35% down
// the view, as the laptop's spring). Pages added on the iPad (fractional keys) count as the end of the page before;
// a page split by strips of paper counts as one page from its first piece to its last.
const PLACE_AT = 0.35
/** Where an element is in the stage's scrolled content (px from its top; offsetTop isn't, the stage isn't positioned) */
const topIn = (stage: HTMLElement, el: HTMLElement): number => el.getBoundingClientRect().top - stage.getBoundingClientRect().top + stage.scrollTop
function pageSpan(stage: HTMLElement, key: number): { top: number; h: number } | null {
  const rs = [...stage.querySelectorAll<HTMLElement>(`[data-page="${key}"]`)].filter((e) => e.offsetHeight).map((e) => ({ t: topIn(stage, e), h: e.getBoundingClientRect().height }))
  if (!rs.length) return null
  const top = Math.min(...rs.map((r) => r.t))
  return { top, h: Math.max(...rs.map((r) => r.t + r.h)) - top }
}
function placeAt(stage: HTMLElement, frac = PLACE_AT): { page: number; fy: number } | null {
  const y = stage.scrollTop + stage.clientHeight * frac
  for (const el of stage.querySelectorAll<HTMLElement>('[data-page]')) {
    if (!el.offsetHeight || topIn(stage, el) + el.getBoundingClientRect().height + 16 <= y) continue
    const key = Number(el.dataset.page)
    if (!Number.isInteger(key)) return { page: Math.max(1, Math.floor(key)), fy: 1 }
    const s = pageSpan(stage, key)
    return s ? { page: key, fy: Math.min(1, Math.max(0, (y - s.top) / s.h)) } : null
  }
  return null
}
function scrollToPlace(stage: HTMLElement, p: { page: number; fy: number }): boolean {
  const s = pageSpan(stage, p.page)
  if (!s) return false
  stage.scrollTop = s.top + p.fy * s.h - stage.clientHeight * PLACE_AT
  return true
}

export function Reader({ id, onSide, place }: { id: string; onSide?: () => void; place?: { page: number; fy: number; id: string } }): ReactNode {
  // D1.3 Fine Pencil applies only while the Reader is open: on before anything inside measures the page, off as it
  // closes (the other screens never see it)
  useState(enterFine)
  useLayoutEffect(() => {
    enterFine()
    return leaveFine
  }, [])
  const item = useCmp((s) => s.remote?.library.find((i) => i.id === id) ?? s.remote?.reading.find((r) => r.id === id))
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [aspect, setAspect] = useState<number[]>([])
  const [err, setErr] = useState<string | null>(null)
  const [strokes, setStrokes] = useState<InkStroke[]>([])
  const [objects, setObjects] = useState<AnnObject[]>([])
  const [hls, setHls] = useState<Hl[]>([])
  // Tools and their settings (remembered on this iPad)
  /** null: no tool in hand (the Pencil scrolls) */
  const [tool, setTool] = useState<Tool | null>(() => load<Tool>('millex.tool', 'pen'))
  const [penColours, setPenColours] = useState<string[]>(() => load('millex.penColours', ['#1F1F1F', '#2B5DA8', '#C0392B', '#1E8449']))
  const [penIdx, setPenIdx] = useState(() => load('millex.penIdx', 0))
  // Three size presets per tool: tap one to use it, tap it again to change it
  const [penSizes, setPenSizes] = useState<number[]>(() => load('millex.penSizes', [0.6, 1, 1.8]))
  const [penSizeIdx, setPenSizeIdx] = useState(() => load('millex.penSizeIdx', 1))
  const penWidth = penSizes[penSizeIdx] ?? 1
  const [penDash, setPenDash] = useState(() => load('millex.penDash', false))
  const [penArrow, setPenArrow] = useState<'none' | 'end' | 'both'>(() => load('millex.penArrow', 'none'))
  /** arrowheads' length (share of the first heads'); hold the arrow button to change it */
  const [penHead, setPenHead] = useState<number>(() => load('millex.penHead', ARROW_HEAD))
  const [headEdit, setHeadEdit] = useState(false)
  const headHold = useRef<{ t: ReturnType<typeof setTimeout> | null; fired: boolean }>({ t: null, fired: false })
  /** the first page's width in mm (sizes are shown in mm on it); A4 until it's known */
  const [pageMm, setPageMm] = useState(210)
  const [markColours, setMarkColours] = useState<string[]>(() => load('millex.markColours', ['#F7D046', '#7FD18B', '#F59CC0', '#8EC5FF']))
  const [markIdx, setMarkIdx] = useState(() => load('millex.markIdx', 0))
  const [markSizes, setMarkSizes] = useState<number[]>(() => load('millex.markSizes', [0.6, 1, 1.6]))
  const [markSizeIdx, setMarkSizeIdx] = useState(() => load('millex.markSizeIdx', 1))
  const markSize = markSizes[markSizeIdx] ?? 1
  const [eraserSizes, setEraserSizes] = useState<number[]>(() => load('millex.eraserSizes', [0.008, 0.016, 0.032]))
  const [eraserIdx, setEraserIdx] = useState(() => load('millex.eraserIdx', 1))
  const eraserR = eraserSizes[eraserIdx] ?? 0.016
  const [sizeEdit, setSizeEdit] = useState<{ tool: 'pen' | 'highlighter' | 'eraser'; i: number } | null>(null)
  const [lassoKind, setLassoKind] = useState<'rect' | 'free'>(() => load('millex.lassoKind', 'free'))
  const [laserKind, setLaserKind] = useState<'dot' | 'line'>(() => load('millex.laserKind', 'dot'))
  /** the laser's fade after the pen lifts (a newer stroke cancels it) */
  const laserFade = useRef(0)
  /** the laser line that's fading (it comes back if the Pencil goes down again on that page) */
  const laserLast = useRef<{ page: number; trail: [number, number][][] } | null>(null)
  const [selMode, setSelMode] = useState<'whole' | 'touch'>(() => load('millex.selMode', 'whole'))
  /** the highlighter: freehand ink (the iPad's way) or on the text, word by word (the laptop's way) */
  const [markMode, setMarkMode] = useState<'free' | 'text'>(() => load('millex.markMode', 'free'))
  /** the paper's chapters (its bookmarks, or the headings in its text): Pages sheet and the scrubber's marks */
  const [chapterList, setChapterList] = useState<Chapter[]>([])
  /** every page's text, for the highlighter on text (read once the highlighter is set to text) */
  const [texts, setTexts] = useState<PageText[] | null>(null)
  /** the lasso's Transform: handles on the selection; `thick`: line widths scale with it */
  const [xmode, setXmode] = useState(false)
  const [thick, setThick] = useState<boolean>(() => load('millex.xformThick', true))
  const [textSize, setTextSize] = useState(() => load('millex.textSize', 0.022))
  const [graph, setGraph] = useState(false)
  const [gtool, setGtool] = useState<GraphTool>('point')
  /** D1.6: node and edge size together, one of five stops; the slider also resizes the cluster in hand */
  const [graphStop, setGraphStop] = useState(2)
  const [activeNode, setActiveNode] = useState<string | null>(null)
  const [arrows, setArrows] = useState(false)
  const [menu, setMenu] = useState<'maths' | 'pages' | null>(null)
  /** Pages › Split: the paper of the strip the next tap on a page sets in, there */
  const [splitPaper, setSplitPaper] = useState<Inserted['paper'] | null>(null)
  // Selection, clipboard, a pending edge, what's live
  const [sel, setSel] = useState<{ page: number; s: Selection } | null>(null)
  const [clip, setClip] = useState<{ strokes: InkStroke[]; objects: AnnObject[]; page: number } | null>(null)
  const [pending, setPending] = useState<string | null>(null)
  const [live, setLive] = useState<Live | null>(null)
  // The stroke or drag in progress: the ref is always current (the Pencil's events come faster than renders). Ink,
  // the eraser and the lasso are painted straight into the page's live SVG; only drags (a node, the selection, an
  // edge) go through React state, which redraws the page.
  const liveRef = useRef<Live | null>(null)
  const liveState = useRef<Live | null>(null)
  const painters = useRef(new Map<number, Set<Painter>>())
  const paintOn = (page: number, what: LivePaint | null | 'commit'): void => painters.current.get(page)?.forEach((p) => p(what))
  const setL = (v: Live | null, saving = false): void => {
    const prev = liveRef.current
    liveRef.current = v
    if (prev && PAINTED.has(prev.kind) && !(v && PAINTED.has(v.kind) && v.page === prev.page)) paintOn(prev.page, saving ? 'commit' : null)
    if (v && PAINTED.has(v.kind)) paintOn(v.page, livePaint(v))
    const state = v && !PAINTED.has(v.kind) ? v : null
    if (state !== liveState.current) {
      liveState.current = state
      setLive(state)
    }
  }
  const [labelFor, setLabelFor] = useState<AnnObject | null>(null)
  const [textAt, setTextAt] = useState<{ page: number; x: number; y: number; edit?: AnnObject } | null>(null)
  /** D1.3 · a finger held still on a page: the menu there (Paste, Text, Space) */
  const [held, setHold] = useState<{ page: number; xy: XY; x: number; y: number } | null>(null)
  /** what a copy in here put on the iPad's clipboard, so Paste knows the ink is still the latest thing copied */
  const clipMark = useRef('')
  const imageInput = useRef<HTMLInputElement>(null)
  // View
  const [zoom, setZoom] = useState(1)
  const [fit, setFit] = useState(800)
  const [current, setCurrent] = useState(1)
  const [jump, setJump] = useState(false)
  const [find, setFind] = useState<{ q: string; matches: Match[]; at: number; pages: PageText[] | null } | null>(null)
  const undo = useRef<Change[]>([])
  const redo = useRef<Change[]>([])
  const [, bump] = useState(0)
  const stage = useRef<HTMLDivElement>(null)
  const pagesEl = useRef<HTMLDivElement>(null)
  const pinch = useRef<Pinch | null>(null)
  const anchor = useRef<{ q: XY; k: number; m: XY } | null>(null)
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom
  /** a pinch has the stage's own scrolling held still (see freeze below) */
  const frozen = useRef(false)
  /** a tool (or a maths mode) is in hand: the Pencil draws rather than scrolls */
  const drawing = graph || tool !== null || splitPaper !== null
  const drawingRef = useRef(drawing)
  drawingRef.current = drawing
  const queueInk = useCmp((s) => s.queueInk)
  const say = useCmp((s) => s.say)
  const placeKey = `millex.page:${id}:pdf`

  useEffect(() => save('millex.penColours', penColours), [penColours])
  useEffect(() => save('millex.markColours', markColours), [markColours])
  useEffect(() => save('millex.penSizes', penSizes), [penSizes])
  useEffect(() => save('millex.markSizes', markSizes), [markSizes])
  useEffect(() => save('millex.eraserSizes', eraserSizes), [eraserSizes])
  useEffect(() => save('millex.penHead', penHead), [penHead])
  useEffect(() => save('millex.lassoKind', lassoKind), [lassoKind])
  useEffect(() => save('millex.markMode', markMode), [markMode])
  // The page text, read once the highlighter is on text (find reads the same, once per paper)
  useEffect(() => {
    setTexts(null)
    setChapterList([])
    if (!doc) return
    let gone = false
    // the chapters once the pages are up (reading the text of every page takes a moment)
    const t = setTimeout(() => void readChapters(doc).then((c) => !gone && setChapterList(c)).catch(() => undefined), 1500)
    return () => {
      gone = true
      clearTimeout(t)
    }
  }, [doc])
  useEffect(() => {
    if (!doc || texts || tool !== 'highlighter' || markMode !== 'text') return
    let gone = false
    void textIndex(doc).then((t) => !gone && setTexts(t))
    return () => void (gone = true)
  }, [doc, texts, tool, markMode])
  useEffect(() => save('millex.xformThick', thick), [thick])
  useEffect(() => save('millex.laserKind', laserKind), [laserKind])
  useEffect(() => save('millex.selMode', selMode), [selMode])
  // What's in hand is kept too (the tool, which colour and size of each, dashed, arrows, text size), so the next paper
  // or the next visit starts as you left it rather than with the middle size. Putting the tool down isn't kept.
  useEffect(() => void (tool && save('millex.tool', tool)), [tool])
  useEffect(() => save('millex.penIdx', penIdx), [penIdx])
  useEffect(() => save('millex.penSizeIdx', penSizeIdx), [penSizeIdx])
  useEffect(() => save('millex.penDash', penDash), [penDash])
  useEffect(() => save('millex.penArrow', penArrow), [penArrow])
  useEffect(() => save('millex.markIdx', markIdx), [markIdx])
  useEffect(() => save('millex.markSizeIdx', markSizeIdx), [markSizeIdx])
  useEffect(() => save('millex.eraserIdx', eraserIdx), [eraserIdx])
  useEffect(() => save('millex.textSize', textSize), [textSize])
  useEffect(() => {
    if (!sel) setXmode(false)
  }, [sel])

  // Load the PDF, its ink and page objects, and the laptop's highlights (they belong to the original).
  useEffect(() => {
    let cancelled = false
    setDoc(null)
    setErr(null)
    pdfjs
      .getDocument({ url: pdfUrl(id) })
      .promise.then(async (d) => {
        if (cancelled) return
        const first = await d.getPage(1)
        const v = first.getViewport({ scale: 1 })
        setAspect(Array(d.numPages).fill(v.height / v.width))
        setPageMm((v.width * 25.4) / 72)
        setDoc(d)
        for (let n = 2; n <= d.numPages && !cancelled; n++) {
          const p = await d.getPage(n)
          const vp = p.getViewport({ scale: 1 })
          const a = vp.height / vp.width
          setAspect((cur) => (Math.abs((cur[n - 1] ?? a) - a) > 0.01 ? cur.map((x, i) => (i === n - 1 ? a : x)) : cur))
        }
      })
      .catch((e) => {
        reportError('reader: open PDF', e)
        if (!cancelled) setErr((e as Error).message)
      })
    void fetchCached<Hl[]>(`/api/ann/${id}`).then((h) => !cancelled && setHls(h ?? []))
    return () => {
      cancelled = true
    }
  }, [id])

  // DS.2 · The drawings (and highlights), from the laptop: when the paper opens, then again every few seconds and when the app comes
  // back (unchanged → the laptop answers 204), so what's on the laptop is what's here: nothing drawn here can hide on
  // the laptop only. Changes not sent yet are laid over what comes back, and a reply that crossed a change made or
  // sent meanwhile is skipped (the next one has it). Only ever reads: nothing is deleted on either side by this.
  const localGen = useRef(0)
  const keepPlace = useRef<{ page: number; fy: number } | null>(null)
  useEffect(() => {
    let stop = false
    let tag = ''
    let t = 0
    const mine = (): InkOp[] => useCmp.getState().inkQueue.filter((op) => op.item === id)
    const pull = async (): Promise<void> => {
      const gen = localGen.current
      const q0 = mine()
      try {
        const r = await fetch(`/api/annot/${id}`, { headers: { ...headers(), 'X-Have': tag } })
        if (r.status === 200 && !stop) {
          const a = (await r.json()) as { ink?: InkStroke[]; objects?: AnnObject[]; highlights?: Hl[] }
          const q = mine()
          if (localGen.current === gen && q.length === q0.length && q.every((op, i) => op === q0[i])) {
            // the highlights too: the laptop's, and the ones made here (on text)
            const m = withPending(a.ink ?? [], a.objects ?? [], q, a.highlights ?? [])
            tag = r.headers.get('X-Etag') ?? ''
            setStrokes((cur) => (same(cur, m.ink) ? cur : m.ink))
            setObjects((cur) => (same(cur, m.objects) ? cur : m.objects))
            if (a.highlights) setHls((cur) => (same(cur, m.hls) ? cur : m.hls))
          }
        }
      } catch {
        // offline: try again shortly
      }
      if (!stop) t = window.setTimeout(pull, tag ? 6000 : 2000)
    }
    void pull()
    const back = (): void => {
      if (document.visibilityState !== 'visible') return
      clearTimeout(t)
      void pull()
    }
    addEventListener('visibilitychange', back)
    return () => {
      stop = true
      clearTimeout(t)
      removeEventListener('visibilitychange', back)
    }
  }, [id])

  useEffect(() => {
    if (!stage.current) return
    // A new width (the iPad turned, split view): the same place stays in view, not the same scroll offset
    const ro = new ResizeObserver(([e]) => {
      const f = Math.max(300, Math.min(1100, e.contentRect.width - 48))
      // (a pinch holds the stage still with overflow: hidden, which can drop a scrollbar: not a real resize)
      if (frozen.current) return
      setFit((cur) => {
        if (cur !== f && stage.current && !keepPlace.current) keepPlace.current = placeAt(stage.current)
        return f
      })
    })
    ro.observe(stage.current)
    return () => ro.disconnect()
  }, [])
  const width = Math.round(fit * zoom)
  useLayoutEffect(() => {
    const p = keepPlace.current
    keepPlace.current = null
    if (p && stage.current) scrollToPlace(stage.current, p)
  }, [fit])

  // Pages in reading order (the PDF's and inserted ones), and what's on each
  const inserted = useMemo(() => objects.filter((o): o is Inserted => o.kind === 'page'), [objects])
  const order = useMemo(() => (doc ? pageOrder(doc.numPages, inserted) : []), [doc, inserted])
  // What's on the scroll: pages, and the pieces of pages that strips split
  const layout = useMemo(() => (doc ? pageLayout(doc.numPages, inserted) : []), [doc, inserted])
  /** whole pages (strips aren't counted: they're part of their page) */
  const pages = useMemo(() => order.filter((p) => !p.inserted || !isStrip(p.inserted)), [order])
  const aspectOf = useCallback((key: number): number => inserted.find((p) => p.page === key)?.aspect ?? aspect[Math.round(key) - 1] ?? aspect[0] ?? 1.3, [inserted, aspect])
  // Per page, the same list as before unless that page changed: a new stroke redraws its page, not every page
  const strokesBy = useByPage(strokes)
  const objectsBy = useByPage(useMemo(() => objects.filter((o) => o.kind !== 'page'), [objects]))
  const hlBy = useByPage(hls)

  // Back to where you were in this paper
  useEffect(() => {
    if (!doc || !stage.current) return
    const p = Number(localStorage.getItem(placeKey) ?? 1)
    if (p !== 1) setTimeout(() => stage.current?.querySelector(`[data-page="${p}"]`)?.scrollIntoView(), 50)
  }, [doc])
  // D1.7 · the laptop asked to show a place here: go there once the pages are laid out
  useEffect(() => {
    if (!place || !doc) return
    // Pages take their real heights as they render, so the place is held for a moment (until you touch the page)
    let tries = 0
    let held = 0
    const el = stage.current
    const stop = (): void => clearInterval(t)
    const t = setInterval(() => {
      if (++tries > 60) return stop()
      if (!stage.current || !scrollToPlace(stage.current, place)) return
      if (held++ === 0) say(`Showing the laptop's place: p.${place.page}`)
      if (held > 12) stop()
    }, 150)
    el?.addEventListener('pointerdown', stop)
    el?.addEventListener('wheel', stop)
    return () => {
      stop()
      el?.removeEventListener('pointerdown', stop)
      el?.removeEventListener('wheel', stop)
    }
  }, [place?.id, doc])
  // ---------------------------------------------------------------------------------------------- P4.7 spring
  // As on the laptop: the spring button plants a spring where you're reading; pressed again it springs you back there,
  // and the spring moves to where you were, so it bounces between two places. Hold the button to remove it. One per
  // paper, kept on this iPad.
  const springKey = `millex.spring:${id}`
  const [spring, setSpringNow] = useState<{ page: number; fy: number } | null>(() => load(springKey, null))
  const [springDir, setSpringDir] = useState<'up' | 'down' | null>(null)
  const [landing, setLanding] = useState<{ page: number; fy: number; key: number } | null>(null)
  useEffect(() => setSpringNow(load(springKey, null)), [id])
  const setSpring = (p: { page: number; fy: number } | null): void => {
    setSpringNow(p)
    if (p) save(springKey, p)
    else localStorage.removeItem(springKey)
  }
  const springDirOf = (): void => {
    const el = stage.current
    const sp = spring && el ? pageSpan(el, spring.page) : null
    if (!el || !spring || !sp) return setSpringDir(null)
    const y = sp.top + spring.fy * sp.h - el.scrollTop
    setSpringDir(y < 12 ? 'up' : y > el.clientHeight - 12 ? 'down' : null)
  }
  useEffect(springDirOf, [spring, zoom, doc, layout])
  const springNow = (): void => {
    const el = stage.current
    const here = el && placeAt(el)
    if (!el || !here) return
    if (!spring) {
      setSpring(here)
      return say(`Spring set on p.${here.page} · press again to spring back here (hold to remove)`)
    }
    const sp = pageSpan(el, spring.page)
    const hp = pageSpan(el, here.page)
    if (sp && hp && Math.abs(sp.top + spring.fy * sp.h - (hp.top + here.fy * hp.h)) < 60) return say('You are at the spring · hold the button to remove it')
    userMoved()
    scrollToPlace(el, spring)
    setLanding({ ...spring, key: Date.now() })
    setSpring(here)
  }
  const springHold = useRef<{ t: ReturnType<typeof setTimeout> | null; fired: boolean }>({ t: null, fired: false })

  const showOnLaptop = (): void => {
    const p = stage.current && placeAt(stage.current)
    if (!p) return
    send({ kind: 'place.show', item: id, ...p })
    say(`Showing p.${p.page} on the laptop`)
  }

  // ---------------------------------------------------------------------------------------------- D1.8 live follow
  // Hold the button: the laptop follows this reader live; hold the laptop's: this reader follows the laptop. The
  // leader sends its view when its scrolling stops; the follower (zoomed out) moves only when that view is off its
  // screen: a glide, or a jump when it's far. Scrolling or panning the follower (not zooming) ends it, and so does
  // pressing either button again.
  const track = useTrack((s) => s.track)
  const leading = !!track && track.primary === 'ipad' && track.item === id
  const following = !!track && track.primary === 'laptop' && track.item === id
  const viewNow = (): TrackView | null => {
    const el = stage.current
    const mid = el && placeAt(el)
    if (!el || !mid) return null
    return { item: id, ...mid, top: placeAt(el, 0) ?? mid, bottom: placeAt(el, 1) ?? mid }
  }
  const toggleLive = (): void => {
    if (useTrack.getState().track) {
      stopTrack()
      say('Stopped following')
      return
    }
    const v = viewNow()
    if (!v) return
    startTrack(v)
    say('Live: the laptop follows this page · press again to stop')
  }
  const liveHold = useRef<number | null>(null)
  const holdDown = (): void => {
    liveHold.current = window.setTimeout(() => {
      liveHold.current = null
      toggleLive()
    }, TRACK_HOLD_MS)
  }
  const holdUp = (fire: boolean): void => {
    if (liveHold.current === null) return
    clearTimeout(liveHold.current)
    liveHold.current = null
    if (fire) (useTrack.getState().track ? toggleLive : showOnLaptop)()
  }
  const userMoved = (): void => {
    if (useTrack.getState().track?.primary !== 'laptop') return
    stopTrack()
    say('Stopped following the laptop')
  }
  // Leading: the view when scrolling stops (and at once when the paper opens)
  const leadTimer = useRef(0)
  useEffect(() => {
    if (!leading || !doc) return
    const t = setTimeout(() => void ((v) => v && updateTrack(v))(viewNow()), 600)
    return () => clearTimeout(t)
  }, [leading, doc])
  // Following: zoomed out when it starts; then to the leader's view when that's off this screen
  const followed = useRef<string | null>(null)
  useEffect(() => {
    if (!following || !track || followed.current === track.id) return
    followed.current = track.id
    setZoom((z) => clampZoom(Math.min(z, 0.6)))
  }, [following, track?.id])
  useEffect(() => {
    if (!following || !track || !doc) return
    const t = setTimeout(() => {
      const el = stage.current
      if (!el) return
      const yOf = (p: { page: number; fy: number }): number | null => {
        const sp = pageSpan(el, p.page)
        return sp ? sp.top + p.fy * sp.h : null
      }
      const a = yOf(track.top)
      const b = yOf(track.bottom)
      if (a === null || b === null) return
      const top = el.scrollTop
      const h = el.clientHeight
      if (a >= top && b <= top + h) return // in view already: small moves change nothing here
      const target = b - a <= h ? (a + b) / 2 - h / 2 : a - 16
      if (Math.abs(target - top) > 3 * h) el.scrollTop = target
      else el.scrollTo({ top: target, behavior: 'smooth' })
    }, 250)
    return () => clearTimeout(t)
  }, [following, track?.id, track?.top.page, track?.top.fy, track?.bottom.page, track?.bottom.fy, doc, zoom])
  // Following: a finger moving the page (or the Pencil, when it scrolls) ends it; two fingers (zoom) don't
  useEffect(() => {
    const el = stage.current
    if (!following || !el) return
    let start: { id: number; x: number; y: number } | null = null
    const counts = (t: Touch): boolean => !(drawingRef.current && (t as Touch & { touchType?: string }).touchType === 'stylus')
    const down = (e: TouchEvent): void => {
      const ts = [...e.touches].filter(counts)
      start = ts.length === 1 ? { id: ts[0].identifier, x: ts[0].clientX, y: ts[0].clientY } : null
    }
    const move = (e: TouchEvent): void => {
      const ts = [...e.touches].filter(counts)
      if (!start || ts.length !== 1 || ts[0].identifier !== start.id) return void (ts.length > 1 && (start = null))
      if (Math.hypot(ts[0].clientX - start.x, ts[0].clientY - start.y) > 12) {
        start = null
        userMoved()
      }
    }
    el.addEventListener('touchstart', down, { passive: true })
    el.addEventListener('touchmove', move, { passive: true })
    return () => {
      el.removeEventListener('touchstart', down)
      el.removeEventListener('touchmove', move)
    }
  }, [following])

  const onScroll = (): void => {
    const el = stage.current
    if (!el) return
    if (leading) {
      clearTimeout(leadTimer.current)
      leadTimer.current = window.setTimeout(() => void ((v) => v && updateTrack(v))(viewNow()), 300)
    }
    let cur = order[0]?.key ?? 1
    for (const p of el.querySelectorAll<HTMLElement>('[data-page]')) if (p.offsetTop - el.scrollTop < el.clientHeight / 2) cur = Number(p.dataset.page)
    if (cur !== current) {
      setCurrent(cur)
      localStorage.setItem(placeKey, String(cur))
    }
    if (spring) springDirOf()
  }

  // ---------------------------------------------------------------------------------------------- pinch and pan
  useEffect(() => {
    const el = stage.current
    if (!el) return
    const stylus = (e: TouchEvent): boolean => [...e.touches].some((t) => (t as Touch & { touchType?: string }).touchType === 'stylus')
    const mid = (e: TouchEvent): XY => [(e.touches[0].clientX + e.touches[1].clientX) / 2, (e.touches[0].clientY + e.touches[1].clientY) / 2]
    const span = (e: TouchEvent): number => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY)
    const show = (p: Pinch): void => {
      const inner = pagesEl.current
      if (!inner) return
      inner.style.willChange = 'transform'
      inner.style.transformOrigin = `${p.q[0]}px ${p.q[1]}px`
      inner.style.transform = `translate(${p.m[0] - p.m0[0]}px, ${p.m[1] - p.m0[1]}px) scale(${p.k})`
    }
    // With a tool in hand the stage has touch-action: none (the Pencil draws, never scrolls), and a finger scrolls it
    // here instead, with a glide when it lets go. Safari never starts a scroll of its own then: once it has one going
    // (a finger on the page), it keeps every new touch for it, and the Pencil couldn't draw until the finger lifted.
    const fingers = (l: TouchList): Touch[] => [...l].filter((t) => (t as Touch & { touchType?: string }).touchType !== 'stylus')
    let pan: { id: number; x: number; y: number; t: number; vx: number; vy: number } | null = null
    let glide = 0
    const stopGlide = (): void => {
      cancelAnimationFrame(glide)
      glide = 0
    }
    const start = (e: TouchEvent): void => {
      stopGlide()
      // The Pencil mustn't scroll while it draws; but a Pencil tap on a button (the lasso's Copy, Delete…) must still
      // click it. With no tool in hand it scrolls like a finger.
      if (stylus(e)) {
        pan = null
        return void (drawingRef.current && !(e.target as Element).closest?.('button, input, label, .r-selbar, .r-xh') && e.preventDefault())
      }
      const f = fingers(e.touches)
      if (drawingRef.current && f.length === 1) pan = { id: f[0].identifier, x: f[0].clientX, y: f[0].clientY, t: e.timeStamp, vx: 0, vy: 0 }
      else pan = null
      if (e.touches.length !== 2 || !pagesEl.current) return
      e.preventDefault()
      // Hold Safari's own scrolling still for the pinch: the first finger may already have started one, and it would
      // carry on while the pages are pinched and glide on afterwards, from its old offset in pages that are now much
      // shorter, i.e. many pages further on (a quick zoom out jumped ahead).
      el.style.overflow = 'hidden'
      frozen.current = true
      const m0 = mid(e)
      const r = pagesEl.current.getBoundingClientRect()
      pinch.current = { d0: span(e), m0, q: [m0[0] - r.left, m0[1] - r.top], z0: zoomRef.current, k: 1, m: m0 }
    }
    const move = (e: TouchEvent): void => {
      // While the Pencil is on the page the page holds still under it (a resting finger doesn't move it)
      if (stylus(e)) return void (drawingRef.current && !(e.target as Element).closest?.('button, input, label, .r-selbar, .r-xh') && e.preventDefault())
      const f = pan && !pinch.current ? fingers(e.touches).find((t) => t.identifier === pan!.id) : undefined
      if (pan && f) {
        const dt = Math.max(1, e.timeStamp - pan.t)
        const dx = f.clientX - pan.x
        const dy = f.clientY - pan.y
        el.scrollLeft -= dx
        el.scrollTop -= dy
        // px per ms, smoothed over the last few moves
        pan = { ...pan, x: f.clientX, y: f.clientY, t: e.timeStamp, vx: 0.8 * (dx / dt) + 0.2 * pan.vx, vy: 0.8 * (dy / dt) + 0.2 * pan.vy }
        return
      }
      const p = pinch.current
      if (!p || e.touches.length !== 2) return
      e.preventDefault()
      p.k = clampZoom(p.z0 * (span(e) / p.d0)) / p.z0
      p.m = mid(e)
      show(p)
    }
    const end = (e: TouchEvent): void => {
      if (pan && [...e.changedTouches].some((t) => t.identifier === pan!.id)) {
        // Let go while moving: glide on, slowing down (as a native scroll does)
        let { vx, vy } = pan
        const fresh = e.timeStamp - pan.t < 80
        pan = null
        if (fresh && Math.hypot(vx, vy) > 0.15) {
          let last = performance.now()
          const step = (now: number): void => {
            const dt = Math.min(32, now - last)
            last = now
            el.scrollLeft -= vx * dt
            el.scrollTop -= vy * dt
            const k = Math.pow(0.996, dt)
            vx *= k
            vy *= k
            glide = Math.hypot(vx, vy) > 0.02 ? requestAnimationFrame(step) : 0
          }
          glide = requestAnimationFrame(step)
        }
      }
      const p = pinch.current
      if (!p || e.touches.length >= 2) return
      pinch.current = null
      const z = clampZoom(p.z0 * p.k)
      if (Math.abs(z - zoomRef.current) < 0.005) {
        anchor.current = { q: p.q, k: 1, m: p.m }
        settle()
      } else {
        anchor.current = { q: p.q, k: p.k, m: p.m }
        setZoom(z)
      }
    }
    const gesture = (e: Event): void => e.preventDefault()
    el.addEventListener('touchstart', start, { passive: false })
    el.addEventListener('touchmove', move, { passive: false })
    el.addEventListener('touchend', end)
    el.addEventListener('touchcancel', end)
    el.addEventListener('gesturestart', gesture)
    el.addEventListener('gesturechange', gesture)
    return () => {
      stopGlide()
      el.removeEventListener('touchstart', start)
      el.removeEventListener('touchmove', move)
      el.removeEventListener('touchend', end)
      el.removeEventListener('touchcancel', end)
      el.removeEventListener('gesturestart', gesture)
      el.removeEventListener('gesturechange', gesture)
    }
  }, [])
  const settle = (): void => {
    const a = anchor.current
    const el = stage.current
    const inner = pagesEl.current
    if (!a || !el || !inner) return
    anchor.current = null
    inner.style.transform = ''
    inner.style.willChange = ''
    const r = inner.getBoundingClientRect()
    el.scrollLeft += r.left + a.q[0] * a.k - a.m[0]
    el.scrollTop += r.top + a.q[1] * a.k - a.m[1]
    // Let the stage scroll again a frame later, and for a moment keep it where the pinch left it: a scroll of
    // Safari's that outlived the pinch would otherwise land somewhere else entirely
    const at = { top: el.scrollTop, left: el.scrollLeft, until: performance.now() + 500 }
    const hold = (): void => {
      if (performance.now() > at.until) return el.removeEventListener('scroll', hold)
      if (Math.abs(el.scrollTop - at.top) > 2 || Math.abs(el.scrollLeft - at.left) > 2) {
        el.scrollTop = at.top
        el.scrollLeft = at.left
      }
    }
    const release = (): void => {
      at.until = 0
      el.removeEventListener('scroll', hold)
      el.removeEventListener('touchstart', release)
      el.removeEventListener('wheel', release)
    }
    requestAnimationFrame(() => {
      if (pinch.current) return // a new pinch already
      el.style.overflow = ''
      frozen.current = false
      el.addEventListener('scroll', hold)
      el.addEventListener('touchstart', release, { once: true })
      el.addEventListener('wheel', release, { once: true })
      setTimeout(release, 600)
    })
  }
  useLayoutEffect(settle, [zoom])

  // ---------------------------------------------------------------------------------------------- changes and undo
  const apply = useCallback(
    (c: Change, record = true): void => {
      if (!c.s.length && !c.o.length && !c.h?.length) return
      localGen.current++
      const hAfter = new Map((c.h ?? []).map(([b, a]) => [(a ?? b)!.id, a]))
      if (hAfter.size)
        setHls((cur) => {
          const out = cur.filter((x) => !hAfter.has(x.id) || hAfter.get(x.id)).map((x) => hAfter.get(x.id) ?? x)
          for (const [i, a] of hAfter) if (a && !cur.some((x) => x.id === i)) out.push(a)
          return out
        })
      const sAfter = new Map(c.s.map(([b, a]) => [(a ?? b)!.id, a]))
      const oAfter = new Map(c.o.map(([b, a]) => [(a ?? b)!.id, a]))
      setStrokes((cur) => {
        const out = cur.filter((x) => !sAfter.has(x.id) || sAfter.get(x.id)).map((x) => sAfter.get(x.id) ?? x)
        for (const [i, a] of sAfter) if (a && !cur.some((x) => x.id === i)) out.push(a)
        return out
      })
      setObjects((cur) => {
        let out = cur.filter((x) => !oAfter.has(x.id) || oAfter.get(x.id)).map((x) => oAfter.get(x.id) ?? x)
        for (const [i, a] of oAfter) if (a && !cur.some((x) => x.id === i)) out.push(a)
        const nodes = new Set(out.filter((o) => o.kind === 'node').map((o) => o.id))
        out = out.filter((o) => o.kind !== 'edge' || (nodes.has(o.from) && nodes.has(o.to)))
        return out
      })
      queueInk({
        item: id,
        add: [...sAfter.values()].filter((x): x is InkStroke => !!x),
        erase: [...sAfter].filter(([, a]) => !a).map(([i]) => i),
        upsert: [...oAfter.values()].filter((x): x is AnnObject => !!x),
        remove: [...oAfter].filter(([, a]) => !a).map(([i]) => i),
        ...(hAfter.size
          ? { hlAdd: [...hAfter.values()].filter((x): x is Hl => !!x) as Highlight[], hlRemove: [...hAfter].filter(([, a]) => !a).map(([i]) => i) }
          : {})
      })
      if (record) {
        undo.current.push(c)
        redo.current = []
        bump((x) => x + 1)
      }
    },
    [id, queueInk]
  )
  const invert = (c: Change): Change => ({ s: c.s.map(([b, a]) => [a, b]), o: c.o.map(([b, a]) => [a, b]), h: c.h?.map(([b, a]) => [a, b]) })
  const undoOne = (): void => {
    const c = undo.current.pop()
    if (!c) return
    apply(invert(c), false)
    redo.current.push(c)
    bump((x) => x + 1)
  }
  const redoOne = (): void => {
    const c = redo.current.pop()
    if (!c) return
    apply(c, false)
    undo.current.push(c)
    bump((x) => x + 1)
  }
  const addStroke = (s: InkStroke): void => apply({ s: [[null, s]], o: [] })
  const putObjects = (before: AnnObject[], after: AnnObject[]): void => {
    const b = new Map(before.map((o) => [o.id, o]))
    const ids = new Set([...before.map((o) => o.id), ...after.map((o) => o.id)])
    const a = new Map(after.map((o) => [o.id, o]))
    apply({ s: [], o: [...ids].map((i) => [b.get(i) ?? null, a.get(i) ?? null]) })
  }
  /** Removing a node takes its edges along (so undo brings them back too). */
  const withEdges = (gone: AnnObject[]): AnnObject[] => {
    const nodes = new Set(gone.filter((o) => o.kind === 'node').map((o) => o.id))
    return [...gone, ...objects.filter((o) => o.kind === 'edge' && !gone.includes(o) && (nodes.has(o.from) || nodes.has(o.to)))]
  }

  // ---------------------------------------------------------------------------------------------- pointer handling
  const st = useRef({ selMode, laserKind, splitPaper, tool, graph, gtool, sel, pending, strokesBy, objectsBy, penColours, penIdx, penWidth, penDash, penArrow, penHead, markColours, markIdx, markSize, lassoKind, graphStop, arrows, aspectOf, textSize, eraserR, markMode, texts, hlBy })
  st.current = { selMode, laserKind, splitPaper, tool, graph, gtool, sel, pending, strokesBy, objectsBy, penColours, penIdx, penWidth, penDash, penArrow, penHead, markColours, markIdx, markSize, lassoKind, graphStop, arrows, aspectOf, textSize, eraserR, markMode, texts, hlBy }
  const hold = useRef<{ t: ReturnType<typeof setTimeout> | null; at: XY }>({ t: null, at: [0, 0] })
  const aheadT = useRef<ReturnType<typeof setTimeout> | null>(null)

  const impl = useRef<Omit<Ctl, 'attach'> & { erase(page: number, xy: XY): void }>(null!)
  impl.current = {
      down(page: number, p: InkPoint): void {
        const c = st.current
        const xy: XY = [p[0], p[1]]
        const a = c.aspectOf(page)
        const objs = c.objectsBy.get(page) ?? []
        const nodes = objs.filter((o): o is Node => o.kind === 'node')
        if (c.splitPaper) {
          // Pages › Split: the strip goes in where the page was tapped (PDF pages only)
          if (Number.isInteger(page)) addStrip(page, p[1], c.splitPaper)
          setSplitPaper(null)
          return
        }
        if (c.graph) {
          if (c.gtool === 'point') {
            const n: AnnObject = { id: newId(), kind: 'node', page, x: xy[0], y: xy[1], r: GRAPH_SIZES[c.graphStop].r, colour: c.penColours[c.penIdx] }
            putObjects([], [n])
            setActiveNode(n.id)
            return
          }
          if (c.gtool === 'edge') return setL({ page, kind: 'edge', from: xy, to: xy, a: nodeAt(nodes, xy, a)?.id ?? null })
          const edges = objs.filter((o): o is Edge => o.kind === 'edge')
          const hitNode = nodeAt(nodes, xy, a)
          const hit = hitNode ?? edgeAt(edges, nodes, xy, a)
          if (hitNode) setActiveNode(hitNode.id)
          else if (hit && hit.kind === 'edge') setActiveNode(hit.from)
          if (c.gtool === 'move') {
            if (hitNode) setL({ page, kind: 'node', id: hitNode.id, d: [0, 0], from: xy })
            return
          }
          if (c.gtool === 'label') {
            if (hit) setLabelFor(hit)
            return
          }
          if (c.gtool === 'paint') {
            if (hit) putObjects([hit], [{ ...hit, colour: c.penColours[c.penIdx], ...(hit.kind === 'node' ? { fill: undefined } : {}) } as AnnObject])
            return
          }
          if (c.gtool === 'delete') {
            if (hit) putObjects(withEdges([hit]), [])
            return
          }
        }
        // The highlighter on text: from the word it lands on (a PDF page with text; elsewhere it draws as ink)
        const pt = c.tool === 'highlighter' && c.markMode === 'text' && Number.isInteger(page) ? c.texts?.[page - 1] : undefined
        if (pt && pt.text.trim()) {
          const k = charAt(pt, xy[0], xy[1])
          if (k === null) return
          const w = wordsBetween(pt, k, k)
          setL({ page, kind: 'texthl', a: k, b: k, rects: mergeRects(w.rects), colour: c.markColours[c.markIdx], from: xy, moved: false })
          return
        }
        if (c.tool === 'pen' || c.tool === 'highlighter') {
          hold.current.at = xy
          const hl = c.tool === 'highlighter'
          const style: InkStyle = hl
            ? { tool: 'highlighter', colour: c.markColours[c.markIdx], width: c.markSize }
            : { tool: 'pen', colour: c.penColours[c.penIdx], width: c.penWidth, dash: c.penDash ? true : undefined, arrow: c.penArrow !== 'none' ? c.penArrow : undefined, head: c.penArrow !== 'none' ? c.penHead : undefined }
          setL({ page, kind: 'ink', points: [p], style })
          return
        }
        if (c.tool === 'laser') {
          laserFade.current++
          const prev = laserLast.current
          laserLast.current = null
          if (prev && prev.page !== page) paintOn(prev.page, null)
          const line = c.laserKind === 'line'
          // a line still fading on this page comes back whole and carries on
          const kept = line && prev && prev.page === page ? prev.trail : []
          setL({ page, kind: 'laser', at: xy, trail: line ? [...kept, [xy]] : null })
          // the glow breathes while the Pencil is down, even held still
          const token = laserFade.current
          const breathe = (): void => {
            const cur = liveRef.current
            if (laserFade.current !== token || !cur || cur.kind !== 'laser') return
            paintOn(cur.page, livePaint(cur))
            requestAnimationFrame(breathe)
          }
          requestAnimationFrame(breathe)
          return
        }
        if (c.tool === 'eraser') {
          // the eraser's area follows the Pencil as a dotted circle while erasing
          setL({ page, kind: 'eraser', at: xy, r: c.eraserR })
          return void impl.current.erase(page, xy)
        }
        if (c.tool === 'lasso') {
          const b = c.sel && c.sel.page === page ? bounds(c.sel.s, c.strokesBy.get(page) ?? [], objs) : null
          if (b && xy[0] >= b[0] - 0.01 && xy[0] <= b[2] + 0.01 && xy[1] >= b[1] - 0.01 && xy[1] <= b[3] + 0.01) return setL({ page, kind: 'move', from: xy, d: [0, 0] })
          setSel(null)
          setL({ page, kind: 'lasso', poly: [xy], rect: c.lassoKind === 'rect' ? xy : undefined })
          return
        }
        if (c.tool === 'text') {
          const t = objs.find((o) => o.kind === 'text' && xy[0] >= o.x && xy[0] <= o.x + o.size * Math.max(2, o.text.length * 0.55) && xy[1] >= o.y && xy[1] <= o.y + o.size * 1.6)
          setTextAt({ page, x: xy[0], y: xy[1], edit: t })
        }
      },
      move(page: number, pts: InkPoint[], ahead?: InkPoint[]): void {
        const c = st.current
        const l = liveRef.current
        if (!l || l.page !== page) {
          if (c.tool === 'eraser' && !c.graph) for (const p of pts) impl.current.erase(page, [p[0], p[1]])
          return
        }
        const last = pts[pts.length - 1] ?? ahead?.[ahead.length - 1]
        if (!last) return
        const xy: XY = [last[0], last[1]]
        if (l.kind === 'eraser') {
          for (const p of pts) impl.current.erase(page, [p[0], p[1]])
          return setL({ ...l, at: xy })
        }
        if (l.kind === 'laser') {
          if (!l.trail) return setL({ ...l, at: xy })
          const trail = l.trail.slice()
          trail[trail.length - 1] = [...trail[trail.length - 1], ...pts.map((p) => [p[0], p[1]] as [number, number])]
          return setL({ ...l, at: xy, trail })
        }
        if (l.kind === 'ink') {
          if (l.straight) return pts.length ? setL({ ...l, points: [l.points[0], snapLine(l.points[0], last, c.aspectOf(page))] }) : undefined
          // Hold still ~0.7 s → a straight line; moving restarts the wait
          if (pts.length && dist(hold.current.at, xy, 1) > 0.004) {
            hold.current.at = xy
            if (hold.current.t) clearTimeout(hold.current.t)
            hold.current.t = setTimeout(() => {
              const cur = liveRef.current
              if (cur && cur.kind === 'ink' && !cur.straight && pathLen(cur.points) > 0.03) setL({ ...cur, straight: true, ahead: undefined, points: [cur.points[0], snapLine(cur.points[0], cur.points[cur.points.length - 1], st.current.aspectOf(cur.page))] })
            }, HOLD_MS)
          }
          // the points are only ever added to (the ref owns them); `ahead` is where the pen is predicted to be by
          // the time this frame shows, drawn but not kept, and dropped if the pen stops (no move for 50 ms), so a
          // pause never leaves the line overshooting
          l.points.push(...pts)
          if (aheadT.current) clearTimeout(aheadT.current)
          aheadT.current = ahead?.length
            ? setTimeout(() => {
                const cur = liveRef.current
                if (cur && cur.kind === 'ink' && cur.ahead) setL({ ...cur, ahead: undefined })
              }, 50)
            : null
          return setL({ ...l, ahead })
        }
        if (l.kind === 'texthl') {
          const pt = c.texts?.[page - 1]
          const k = pt && charAt(pt, xy[0], xy[1], 0.15)
          const moved = l.moved || dist(l.from, xy, 1) > 0.01
          if (!pt || k === null || k === undefined || (k === l.b && moved === l.moved)) return
          return setL({ ...l, b: k, moved, rects: mergeRects(wordsBetween(pt, l.a, k).rects) })
        }
        if (l.kind === 'edge') return setL({ ...l, to: xy })
        if (l.kind === 'lasso') return setL(l.rect ? { ...l, poly: rectPoly(l.rect, xy) } : { ...l, poly: [...l.poly, xy] })
        if (l.kind === 'move' || l.kind === 'node') {
          // only where the Pencil really is (not the guess ahead of it, which comes and goes between events)
          const p = pts[pts.length - 1]
          if (p) setL({ ...l, d: [p[0] - l.from[0], p[1] - l.from[1]] })
          return
        }
      },
      up(page: number, final?: InkPoint[]): void {
        if (hold.current.t) clearTimeout(hold.current.t)
        hold.current.t = null
        const c = st.current
        const l = liveRef.current
        if (l && l.kind === 'laser' && l.page === page) {
          // the laser fades out where it was, only now the Pencil has lifted (going down again stops the fade)
          liveRef.current = null
          const token = ++laserFade.current
          laserLast.current = l.trail ? { page, trail: l.trail } : null
          const hold = l.trail ? LASER_HOLD : 0
          const dur = l.trail ? LASER_FADE : 250
          const t0 = performance.now()
          const fade = (): void => {
            if (laserFade.current !== token) return
            const e = performance.now() - t0 - hold
            const k = e <= 0 ? 1 : 1 - e / dur
            if (k <= 0) {
              laserLast.current = null
              return paintOn(page, null)
            }
            paintOn(page, { ...(livePaint(l) as Extract<LivePaint, { kind: 'laser' }>), fade: k })
            requestAnimationFrame(fade)
          }
          requestAnimationFrame(fade)
          return
        }
        // A stroke being saved stays painted until it's drawn below with the others (no flicker). A quick tap is a
        // dot: one point (no move came before the Pencil lifted), kept like any stroke
        const saving = !!l && l.kind === 'ink' && l.page === page && (l.straight || l.points.length >= 1)
        setL(null, saving)
        if (!l || l.page !== page) return
        const objs = c.objectsBy.get(page) ?? []
        const a = c.aspectOf(page)
        const nodes = objs.filter((o): o is Node => o.kind === 'node')
        const base = { id: newId(), page, created: new Date().toISOString(), device: 'ipad' }
        if (l.kind === 'texthl') {
          // a drag over the text (a tap alone doesn't highlight)
          const pt = c.texts?.[page - 1]
          if (!pt || !l.moved) return
          const w = wordsBetween(pt, l.a, l.b)
          const rects = mergeRects(w.rects).map(([x, y, rw, rh]) => [r4(x), r4(y), r4(rw), r4(rh)] as [number, number, number, number])
          if (rects.length) apply({ s: [], o: [], h: [[null, { id: newId(), page, rects, text: w.text, colour: l.colour, created: base.created }]] })
          return
        }
        if (l.kind === 'ink') {
          if (!saving) return
          // the finished stroke: smoothed both ways now that the whole of it is known (the page hands it over)
          const got = l.straight ? [l.points[0], l.points[l.points.length - 1]] : final && final.length >= 2 ? final : l.points
          // a dot as two points in one place: every stroke has a start and an end
          const points = got.length === 1 ? [got[0], got[0]] : got
          addStroke({ ...base, ...l.style, shape: l.straight ? 'line' : undefined, points, v: 2 })
          return
        }
        if (l.kind === 'edge') {
          // Fusion-style: ends on nodes where there are nodes, new nodes where there aren't
          const made: AnnObject[] = []
          const nodeFor = (xy: XY): string => {
            const hit = nodeAt([...nodes, ...(made as Node[])], xy, a)
            if (hit) return hit.id
            const n: Node = { id: newId(), kind: 'node', page, x: xy[0], y: xy[1], r: GRAPH_SIZES[c.graphStop].r, colour: c.penColours[c.penIdx] }
            made.push(n)
            return n.id
          }
          const dragged = dist(l.from, l.to, a) > 0.02
          if (dragged) {
            const from = l.a ?? nodeFor(l.from)
            const to = nodeFor(l.to)
            if (from !== to) made.push({ id: newId(), kind: 'edge', page, from, to, colour: c.penColours[c.penIdx], arrow: c.arrows || undefined, width: GRAPH_SIZES[c.graphStop].w })
            putObjects([], made)
            setActiveNode(to)
            setPending(null)
            return
          }
          // A tap: the first picks the start (making a node if needed), the second draws the edge
          const target = l.a ?? nodeFor(l.from)
          if (c.pending && c.pending !== target && nodes.some((n) => n.id === c.pending)) {
            made.push({ id: newId(), kind: 'edge', page, from: c.pending, to: target, colour: c.penColours[c.penIdx], arrow: c.arrows || undefined, width: GRAPH_SIZES[c.graphStop].w })
            setActiveNode(target)
            setPending(null)
          } else setPending(target)
          putObjects([], made)
          return
        }
        if (l.kind === 'node') {
          const n = nodes.find((x) => x.id === l.id)
          if (n && (l.d[0] || l.d[1])) putObjects([n], [{ ...n, x: n.x + l.d[0], y: n.y + l.d[1] }])
          return
        }
        if (l.kind === 'lasso') {
          if (l.poly.length < 3) return
          const s = lassoSelect(l.poly, c.strokesBy.get(page) ?? [], objs, c.selMode)
          if (s.strokes.length || s.objects.length) setSel({ page, s })
          return
        }
        if (l.kind === 'move' && c.sel) {
          if (!l.d[0] && !l.d[1]) return
          const ss = c.strokesBy.get(page) ?? []
          const m = moved(c.sel.s, ss, objs, l.d[0], l.d[1])
          apply({ s: m.strokes.map((x) => [ss.find((y) => y.id === x.id)!, x]), o: m.objects.map((x) => [objs.find((y) => y.id === x.id)!, x]) })
        }
      },
      erase(page: number, xy: XY): void {
        const c = st.current
        const a = c.aspectOf(page)
        const r = c.eraserR
        const hit = (c.strokesBy.get(page) ?? []).find((s) => s.points.some(([x, y]) => dist([x, y], xy, a) < r) || (s.shape && s.points.length === 2 && segNear(s.points, xy, a, r)))
        if (hit) return apply({ s: [[hit, null]], o: [] })
        const objs = c.objectsBy.get(page) ?? []
        const nodes = objs.filter((o): o is Node => o.kind === 'node')
        const o = nodeAt(nodes, xy, a, r * 0.5) ?? edgeAt(objs.filter((x) => x.kind === 'edge') as never, nodes, xy, a, r * 0.6) ?? objs.find((t) => t.kind === 'text' && xy[0] >= t.x && xy[0] <= t.x + t.size * Math.max(2, t.text.length * 0.55) && xy[1] >= t.y && xy[1] <= t.y + t.size * 1.6)
        if (o) return putObjects(withEdges([o]), [])
        // a text highlight (the laptop's or one made here): touching any of its lines removes it
        const pad = r * 0.5
        const h = (c.hlBy.get(page) ?? []).find((x) => mergeRects(x.rects).some(([hx, hy, hw, hh]) => xy[0] >= hx - pad && xy[0] <= hx + hw + pad && xy[1] >= hy - pad * a && xy[1] <= hy + hh + pad * a))
        if (h) apply({ s: [], o: [], h: [[h, null]] })
      }
    }
  /** Stable handlers for the pages (so a page that isn't being drawn on doesn't redraw), calling the current logic */
  const ctl = useMemo<Ctl>(
    () => ({
      down: (pg, p) => impl.current.down(pg, p),
      move: (pg, pts, ahead) => impl.current.move(pg, pts, ahead),
      up: (pg, final) => impl.current.up(pg, final),
      attach: (pg, paint) => {
        let set = painters.current.get(pg)
        if (!set) painters.current.set(pg, (set = new Set()))
        set.add(paint)
        return () => void set.delete(paint)
      }
    }),
    []
  )

  // ---------------------------------------------------------------------------------------------- selection actions
  const selPage = sel?.page
  const selStrokes = sel ? (strokesBy.get(sel.page) ?? []).filter((s) => sel.s.strokes.includes(s.id)) : []
  const selObjects = sel ? (objectsBy.get(sel.page) ?? []).filter((o) => sel.s.objects.includes(o.id)) : []
  /** The ink goes on the iPad's clipboard too (as a line naming it), so a later copy in another app wins on Paste. */
  const markClip = (): void => {
    clipMark.current = `mille-X ink · ${newId().slice(0, 6)}`
    if (navigator.clipboard && window.isSecureContext) void navigator.clipboard.writeText(clipMark.current).catch(() => undefined)
  }
  const copySel = (): void => {
    if (!sel) return
    setClip({ strokes: selStrokes, objects: selObjects, page: sel.page })
    markClip()
    say('Copied')
  }
  const cutSel = (): void => {
    if (!sel) return
    setClip({ strokes: selStrokes, objects: selObjects, page: sel.page })
    markClip()
    deleteSel()
  }
  /** Transform: live while a handle is dragged, saved when it's let go (one undo step). */
  const xformSel = (m: Affine | null, done: boolean, turn?: number): void => {
    if (!sel) return
    const page = sel.page
    if (!done) return setL(m ? { page, kind: 'xform', m, turn } : null)
    setL(null)
    if (!m) return
    const ss = strokesBy.get(page) ?? []
    const os = objectsBy.get(page) ?? []
    const t = transformed(sel.s, ss, os, m, aspectOf(page), thick)
    const before = new Map<string, InkStroke | AnnObject>([...ss, ...os].map((x) => [x.id, x]))
    apply({
      s: t.strokes.map((x) => [before.get(x.id) as InkStroke, x]),
      o: t.objects.filter((x) => before.get(x.id) !== x).map((x) => [before.get(x.id) as AnnObject, x])
    })
  }
  const mirrorSel = (axis: 'h' | 'v'): void => {
    if (!sel) return
    const b = bounds(sel.s, strokesBy.get(sel.page) ?? [], objectsBy.get(sel.page) ?? [])
    if (!b) return
    const a = aspectOf(sel.page)
    xformSel(axis === 'h' ? scaleAbout(-1, 1, (b[0] + b[2]) / 2, 0) : scaleAbout(1, -1, 0, ((b[1] + b[3]) / 2) * a), true)
  }
  const duplicateSel = (): void => {
    if (!sel) return
    const d = duplicated(sel.s, strokesBy.get(sel.page) ?? [], objectsBy.get(sel.page) ?? [], 0.02, 0.02)
    apply({ s: d.strokes.map((x) => [null, x]), o: d.objects.map((x) => [null, x]) })
    setSel({ page: sel.page, s: { strokes: d.strokes.map((x) => x.id), objects: d.objects.map((x) => x.id) } })
  }
  const deleteSel = (): void => {
    if (!sel) return
    apply({ s: selStrokes.map((x) => [x, null]), o: withEdges(selObjects).map((x) => [x, null]) })
    setSel(null)
  }
  const colourSel = (colour: string): void => {
    if (!sel) return
    apply({ s: selStrokes.map((x) => [x, { ...x, colour }]), o: selObjects.map((x) => [x, { ...x, colour } as AnnObject]) })
  }
  const paste = (): void => {
    if (!clip) return
    const page = current
    const all = { strokes: clip.strokes.map((s) => s.id), objects: clip.objects.map((o) => o.id) }
    const off = page === clip.page ? 0.03 : 0
    const d = duplicated(all, clip.strokes, clip.objects, off, off, page)
    apply({ s: d.strokes.map((x) => [null, x]), o: d.objects.map((x) => [null, x]) })
    setTool('lasso')
    setSel({ page, s: { strokes: d.strokes.map((x) => x.id), objects: d.objects.map((x) => x.id) } })
  }
  /** The copied ink, centred where the finger was held. */
  const pasteClip = (page: number, xy: XY): void => {
    if (!clip) return say('Nothing to paste')
    const all = { strokes: clip.strokes.map((s) => s.id), objects: clip.objects.map((o) => o.id) }
    const b = bounds(all, clip.strokes, clip.objects)
    const [dx, dy] = b ? [xy[0] - (b[0] + b[2]) / 2, xy[1] - (b[1] + b[3]) / 2] : [0, 0]
    const d = duplicated(all, clip.strokes, clip.objects, dx, dy, page)
    apply({ s: d.strokes.map((x) => [null, x]), o: d.objects.map((x) => [null, x]) })
    setTool('lasso')
    setSel({ page, s: { strokes: d.strokes.map((x) => x.id), objects: d.objects.map((x) => x.id) } })
  }
  /** A picture on the page, centred at xy (made small first), selected so it can be moved or resized at once. */
  const placeImage = async (blob: Blob, page: number, xy: XY): Promise<void> => {
    const pic = await shrinkImage(blob)
    if (!pic) return say("Couldn't read that picture")
    const a = aspectOf(page)
    let w = Math.max(0.12, Math.min(0.45, pic.w / 1400))
    let h = (w * pic.h) / pic.w / a
    if (h > 0.6) [w, h] = [(w * 0.6) / h, 0.6]
    const r4 = (v: number): number => Math.round(v * 1e4) / 1e4
    const o: AnnObject = { id: newId(), kind: 'image', page, x: r4(Math.max(0, Math.min(1 - w, xy[0] - w / 2))), y: r4(Math.max(0, Math.min(1 - h, xy[1] - h / 2))), w: r4(w), h: r4(h), src: pic.src }
    putObjects([], [o])
    setTool('lasso')
    setSel({ page, s: { strokes: [], objects: [o.id] } })
  }
  /** Paste where the finger was held: whatever was copied last. A picture from another app → a picture, text → a
   *  text box, the ink copied in here → the ink. (iOS shows its own Paste button first when another app's copy is
   *  read.) Without the iPad's clipboard (plain HTTP), the ink copied in here. */
  const pasteAt = (h: { page: number; xy: XY }): void => {
    setHold(null)
    const ink = (): void => pasteClip(h.page, h.xy)
    if (!navigator.clipboard || !window.isSecureContext) return ink()
    navigator.clipboard
      .read()
      .then(async (items) => {
        for (const it of items) {
          const img = it.types.find((t) => t.startsWith('image/'))
          if (img) return placeImage(await it.getType(img), h.page, h.xy)
        }
        for (const it of items) {
          if (!it.types.includes('text/plain')) continue
          const t = (await (await it.getType('text/plain')).text()).trim()
          if (!t || (clip && t === clipMark.current)) break
          return putObjects([], [{ id: newId(), kind: 'text', page: h.page, x: Math.min(0.9, h.xy[0]), y: Math.max(0, h.xy[1] - textSize * 0.7), text: t.slice(0, 4000), size: textSize, colour: penColour }])
        }
        ink()
      })
      .catch(() => (clip ? ink() : undefined))
  }
  /** The toolbar's picture button: a photo, a picture from Files or the camera, onto the page in view. */
  const insertImage = (f: File): void => {
    const el = stage.current
    const sp = el && pageSpan(el, current)
    const fy = el && sp ? Math.max(0.15, Math.min(0.85, (el.scrollTop + el.clientHeight / 2 - sp.top) / sp.h)) : 0.4
    void placeImage(f, current, [0.5, fy])
  }
  /** The size slider: new nodes and edges take it, and the cluster in hand (the last node touched) is resized. */
  const resizeCluster = (stop: number): void => {
    setGraphStop(stop)
    const page = objects.find((o) => o.id === activeNode)?.page
    if (!activeNode || page === undefined) return
    const objs = objectsBy.get(page) ?? []
    const edges = objs.filter((o): o is Edge => o.kind === 'edge')
    const ids = cluster(activeNode, edges)
    const { r, w } = GRAPH_SIZES[stop]
    const before = objs.filter((o) => (o.kind === 'node' && ids.has(o.id)) || (o.kind === 'edge' && ids.has(o.from) && ids.has(o.to)))
    putObjects(before, before.map((o) => (o.kind === 'node' ? { ...o, r } : { ...o, width: w }) as AnnObject))
  }
  const tidyPage = (): void => {
    const page = sel?.page ?? current
    const objs = objectsBy.get(page) ?? []
    const nodes = objs.filter((o): o is Node => o.kind === 'node' && (!sel || sel.s.objects.includes(o.id)))
    if (nodes.length < 2) return say('Tidy needs a few nodes on this page')
    const t = tidy(nodes, objs.filter((o) => o.kind === 'edge') as never, aspectOf(page))
    glide(nodes, t)
  }
  /** Nodes glide to new places (Tidy) over ~0.45 s, eased; only the end is saved (and undone in one step). */
  const glide = (before: Node[], after: Node[], ms = 450): void => {
    const by = new Map(before.map((n) => [n.id, n]))
    const t0 = performance.now()
    const step = (now: number): void => {
      const k = Math.min(1, (now - t0) / ms)
      if (k >= 1) return putObjects(before, after)
      const e = 1 - Math.pow(1 - k, 3)
      const frame = new Map(after.map((n) => {
        const b = by.get(n.id) ?? n
        return [n.id, { ...n, x: b.x + (n.x - b.x) * e, y: b.y + (n.y - b.y) * e, r: b.r + (n.r - b.r) * e }]
      }))
      setObjects((cur) => cur.map((o) => frame.get(o.id) ?? o))
      requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }

  // ---------------------------------------------------------------------------------------------- search
  useEffect(() => {
    if (!find || find.pages || !doc) return
    void textIndex(doc).then((pages) => setFind((f) => (f ? { ...f, pages, matches: f.q ? search(pages, f.q) : [] } : f)))
  }, [find?.pages, doc])
  const goMatch = (m: Match | undefined): void => {
    if (!m || !stage.current) return
    userMoved()
    const el = stage.current.querySelector<HTMLElement>(`[data-page="${m.page}"]`)
    if (!el) return
    stage.current.scrollTop = el.offsetTop + m.fy * el.clientHeight - stage.current.clientHeight / 3
  }
  const marks = useMemo(() => {
    const m = new Map<number, { r: [number, number, number, number]; cur: boolean }[]>()
    if (!find?.pages) return m
    find.matches.forEach((x, i) => {
      const pt = find.pages![x.page - 1]
      if (!pt) return
      for (const r of matchRects(pt, x)) m.set(x.page, [...(m.get(x.page) ?? []), { r, cur: i === find.at }])
    })
    return m
  }, [find])

  // ---------------------------------------------------------------------------------------------- pages
  /** A whole page before or after `at` (after a page means after the strips set into it). */
  const addPage = (where: 'before' | 'after', at: number, paper: Inserted['paper']): void => {
    const key = newPageKey(where, at, inserted, order.map((p) => p.key))
    putObjects([], [{ id: newId(), kind: 'page', page: key, paper, aspect: aspectOf(Number.isInteger(at) ? at : Math.floor(at) || 1) }])
    setTimeout(() => stage.current?.querySelector(`[data-page="${key}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 120)
  }
  const insertPage = (after: number, paper: Inserted['paper']): void => addPage('after', after, paper)
  /** The page in view, as a whole page: a strip counts as the page it's set into. */
  /** a chapter: its heading a little below the top of the view */
  const goChapter = (p: { page: number; fy: number }): void => {
    userMoved()
    const el = stage.current
    const sp = el && pageSpan(el, p.page)
    if (el && sp) el.scrollTop = sp.top + p.fy * sp.h - el.clientHeight * CHAPTER_AT
  }
  const pageInView = (): number => {
    const p = inserted.find((x) => x.page === current)
    return p && isStrip(p) ? Math.floor(current) : current
  }
  /** A strip of paper set into PDF page `page` at `y` (it splits the page there); its height starts at a fifth of the
   *  width and is dragged with its arrows. */
  const addStrip = (page: number, y: number, paper: Inserted['paper']): void => {
    const cut = Math.round(Math.max(0.01, Math.min(0.99, y)) * 1e4) / 1e4
    const key = newPageKey('split', page, inserted, order.map((p) => p.key), cut)
    putObjects([], [{ id: newId(), kind: 'page', page: key, paper, aspect: 0.2, cut }])
  }
  /** A strip's new height: what's on it keeps its place (its points are fractions of the height). */
  const resizeStrip = (key: number, a: number): void => {
    const p = inserted.find((x) => x.page === key)
    if (!p || Math.abs(p.aspect - a) < 0.002) return
    const k = p.aspect / a
    const ss = strokesBy.get(key) ?? []
    const os = (objectsBy.get(key) ?? []).filter((o) => o.kind === 'node' || o.kind === 'text' || o.kind === 'image')
    apply({
      s: ss.map((s) => [s, { ...s, points: s.points.map((q) => (q.length > 2 ? [q[0], q[1] * k, q[2]!] : [q[0], q[1] * k]) as InkPoint) }]),
      o: [[p, { ...p, aspect: Math.round(a * 1e4) / 1e4 }], ...os.map((o) => [o, (o.kind === 'image' ? { ...o, y: o.y * k, h: o.h * k } : { ...o, y: (o as Node).y * k }) as AnnObject] as [AnnObject, AnnObject])]
    })
  }
  const stripAct = useRef<(a: 'resize' | 'remove', key: number, aspect?: number) => void>(() => undefined)
  stripAct.current = (a, key, aspect) => (a === 'remove' ? removePage(key) : aspect && resizeStrip(key, aspect))
  const onStrip = useCallback((a: 'resize' | 'remove', key: number, aspect?: number) => stripAct.current(a, key, aspect), [])
  const onHold = useCallback((page: number, xy: XY, x: number, y: number) => {
    navigator.vibrate?.(10)
    setHold({ page, xy, x, y })
  }, [])
  const removePage = (key: number): void => {
    const p = inserted.find((x) => x.page === key)
    if (!p) return
    apply({ s: (strokesBy.get(key) ?? []).map((x) => [x, null]), o: [p, ...(objectsBy.get(key) ?? [])].map((x) => [x, null]) })
  }

  const penColour = penColours[penIdx]
  const selAct = useRef<(a: SelAction) => void>(() => undefined)
  selAct.current = (a) => {
    if (a === 'cut') cutSel()
    else if (a === 'copy') copySel()
    else if (a === 'duplicate') duplicateSel()
    else if (a === 'delete') deleteSel()
    else if (a === 'colour') colourSel(penColour)
    else if (a === 'tidy') tidyPage()
    else if (a === 'transform') setXmode(!xmode)
    else if (a === 'thick') setThick(!thick)
    else if (a === 'mirrorH') mirrorSel('h')
    else if (a === 'mirrorV') mirrorSel('v')
  }
  const onSelAction = useCallback((a: SelAction) => selAct.current(a), [])
  const xformRef = useRef(xformSel)
  xformRef.current = xformSel
  const onXform = useCallback((m: Affine | null, done: boolean, turn?: number) => xformRef.current(m, done, turn), [])
  const n = pages.length
  const curIndex = Math.max(1, pages.findIndex((p) => p.key === current || (Number.isInteger(p.key) && p.key === Math.floor(current) && !pages.some((q) => q.key === current))) + 1)
  const selected = useMemo(() => new Set([...(sel?.s.strokes ?? []), ...(sel?.s.objects ?? [])]), [sel])
  const drawable = true
  /** Pick a tool; tapping the one in hand puts it down (nothing in hand: the Pencil scrolls and zooms). */
  const pickTool = (t: Tool): void => {
    const off = !graph && tool === t
    setTool(off ? null : t)
    setMenu(null)
    setSizeEdit(null)
    setHeadEdit(false)
    setGraph(false)
    setPending(null)
    if (off || t !== 'lasso') setSel(null)
  }
  const leaveMaths = (): void => {
    setGraph(false)
    setPending(null)
    setTool(null)
  }
  // D1.6: what the graph tool in hand does, shown for a moment when it's picked
  const [hint, setHint] = useState(false)
  useEffect(() => {
    if (!graph) return
    setHint(true)
    const t = setTimeout(() => setHint(false), 2200)
    return () => clearTimeout(t)
  }, [graph, gtool])
  /** Colours: tap one to use it; tap the one in use to change it (the colour picker). */
  const swatches = (cols: string[], idx: number, pick: (i: number) => void, change: (cols: string[]) => void): ReactNode =>
    cols.map((c, i) =>
      i === idx ? (
        <label key={i} className="r-sw on" style={{ background: c }} title="Tap to change this colour">
          <input type="color" value={c} onChange={(e) => change(cols.map((x, j) => (j === i ? e.target.value : x)))} />
        </label>
      ) : (
        <button key={i} className="r-sw" style={{ background: c }} onClick={() => pick(i)} aria-label={c} />
      )
    )
  // Sizes in mm on the paper's page , so favourite sizes can be remembered as numbers
  const mmPerBase = pageMm / INK_BASE_WIDTH
  const penMm = (v: number): number => strokeWidth({ tool: 'pen', width: v }, INK_BASE_WIDTH) * mmPerBase
  const markMm = (v: number): number => strokeWidth({ tool: 'highlighter', width: v }, INK_BASE_WIDTH) * mmPerBase
  /** the eraser's diameter */
  const eraserMm = (r: number): number => 2 * r * pageMm
  const headMm = arrowArm(strokeWidth({ tool: 'pen', width: penWidth }, INK_BASE_WIDTH), penHead) * mmPerBase
  const endHold = (): void => {
    if (headHold.current.t) clearTimeout(headHold.current.t)
    headHold.current.t = null
  }
  /** Sizes: tap one to use it; tap the one in use to change it (a slider). */
  const sizes = (which: 'pen' | 'highlighter' | 'eraser', vals: number[], idx: number, pick: (i: number) => void, preview: (v: number) => ReactNode): ReactNode =>
    vals.map((v, i) => (
      <button key={i} className={`r-size${i === idx ? ' on' : ''}`} onClick={() => (setHeadEdit(false), i === idx ? setSizeEdit(sizeEdit && sizeEdit.i === i && sizeEdit.tool === which ? null : { tool: which, i }) : (pick(i), setSizeEdit(null)))} aria-label={`size ${i + 1}`}>
        {preview(v)}
      </button>
    ))

  return (
    <div className="r-root" data-spec-id="D1.3">
      <div className="r-top safe-top">
        {onSide && <button className="c-icon" onClick={onSide} aria-label="Sidebar"><I n="side" /></button>}
        <div className="c-bar-title" style={{ minWidth: 0 }}>
          <strong className="ellipsis">{item?.title ?? 'Paper'}</strong>
        </div>
        <button className="c-icon" onClick={() => setFind(find ? null : { q: '', matches: [], at: 0, pages: null })} aria-label="Search"><I n="search" /></button>
        <button
          className={`c-icon r-spring-btn${spring ? ' on spring-on' : ''}`}
          aria-label="Spring"
          title={spring ? `Spring back to p.${spring.page} (hold: remove it)` : 'Set a spring here, to come back to'}
          data-spec-id="P4.7"
          onPointerDown={() => {
            springHold.current.fired = false
            if (springHold.current.t) clearTimeout(springHold.current.t)
            springHold.current.t = setTimeout(() => {
              springHold.current.fired = true
              if (spring) {
                setSpring(null)
                say('Spring removed')
              }
            }, 600)
          }}
          onPointerUp={() => void (springHold.current.t && clearTimeout(springHold.current.t))}
          onPointerCancel={() => void (springHold.current.t && clearTimeout(springHold.current.t))}
          onContextMenu={(e) => e.preventDefault()}
          onClick={() => !springHold.current.fired && springNow()}
        >
          <I n="spring" />
        </button>
        <button className="c-icon" disabled={!undo.current.length} onClick={undoOne} aria-label="Undo"><I n="undo" /></button>
        <button className="c-icon" disabled={!redo.current.length} onClick={redoOne} aria-label="Redo"><I n="redo" /></button>
        {drawable && n > 0 && <button className={`c-icon${menu === 'pages' || splitPaper ? ' on' : ''}`} onClick={() => (splitPaper ? setSplitPaper(null) : setMenu(menu === 'pages' ? null : 'pages'))} aria-label="Pages" title="Add a page, or split this one"><RI n="addPage" /></button>}
        {n > 0 && <button className="btn mono" onClick={() => setJump(true)}>{curIndex} / {n}</button>}
        <button
          className={`c-icon${track ? ' on live-on' : ''}`}
          data-spec-id="D1.7"
          onPointerDown={() => holdDown()}
          onPointerUp={() => holdUp(true)}
          onPointerLeave={() => holdUp(false)}
          onPointerCancel={() => holdUp(false)}
          onContextMenu={(e) => e.preventDefault()}
          aria-label="Show on the laptop"
          title={track ? (leading ? 'The laptop follows this page · press to stop' : 'Following the laptop · press to stop') : 'Show this place on the laptop · hold: the laptop keeps following'}
        >
          <I n={following ? 'toipad' : 'tolaptop'} />
        </button>
        <button className="c-icon" onClick={() => open(pdfUrl(id))} aria-label="Open the PDF" title="Open the PDF (to save or share it)"><I n="share" /></button>
        <SyncDot text={false} />
      </div>
      {drawable && (
        <div className="r-toolbar">
          <button className={`r-tool${!graph && tool === 'pen' ? ' on' : ''}`} onClick={() => pickTool('pen')} aria-label="Pen"><I n="pen" s={TOOL_IC} /></button>
          <button className={`r-tool${!graph && tool === 'highlighter' ? ' on' : ''}`} onClick={() => pickTool('highlighter')} aria-label="Highlighter" style={(!graph && tool === 'highlighter' ? { '--hl': markColours[markIdx], '--hl-body': markColours[markIdx], '--hl-grey': '#BFC4CA' } : { '--hl': markColours[markIdx] }) as unknown as React.CSSProperties}><RI n="highlighter" s={TOOL_IC} /></button>
          <button className={`r-tool${!graph && tool === 'eraser' ? ' on' : ''}`} onClick={() => pickTool('eraser')} aria-label="Eraser"><I n="eraser" s={TOOL_IC} /></button>
          <button className={`r-tool${!graph && tool === 'lasso' ? ' on' : ''}`} onClick={() => pickTool('lasso')} aria-label="Lasso"><RI n={lassoKind === 'rect' ? 'lassoRect' : 'lassoFree'} s={TOOL_IC} /></button>
          <button className={`r-tool${!graph && tool === 'laser' ? ' on' : ''}`} onClick={() => pickTool('laser')} aria-label="Laser" title="Laser"><RI n="laser" s={TOOL_IC} /></button>
          <button className={`r-tool${!graph && tool === 'text' ? ' on' : ''}`} onClick={() => pickTool('text')} aria-label="Text"><span style={{ font: '600 24px var(--serif, Georgia)' }}>T</span></button>
          <button className="r-tool" onClick={() => imageInput.current?.click()} aria-label="Picture" title="Insert a picture"><RI n="image" s={TOOL_IC} /></button>
          <input
            ref={imageInput}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) insertImage(f)
            }}
          />
          <button className={`r-tool wide${graph ? ' on' : ''}`} onClick={() => (graph ? leaveMaths() : setMenu(menu === 'maths' ? null : 'maths'))} aria-label="Maths" title="Maths modes">
            <RI n="maths" s={TOOL_IC} />
            <svg className="r-caret" width={9} height={6} viewBox="0 0 9 6" aria-hidden><path d="M1 1l3.5 3.5L8 1" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
          <span className="r-sep-v" />
          {/* the current tool's colours and sizes, beside it */}
          {(graph || tool === 'pen' || tool === 'text') && swatches(penColours, penIdx, setPenIdx, setPenColours)}
          {!graph && tool === 'pen' && (
            <>
              <span className="r-sep-v" />
              {sizes('pen', penSizes, penSizeIdx, setPenSizeIdx, (v) => <span style={{ width: 18, height: Math.max(2, Math.min(14, 1 + v * 2.6)), background: 'var(--text)', borderRadius: 4 }} />)}
              <span className="r-sep-v" />
              {/* every option shown, the one in use in orange; a tap moves to the next */}
              <button className="r-opt" onClick={() => setPenDash(!penDash)} aria-label="Solid or dashed" title="Solid / dashed">
                <svg width={32} height={26} viewBox="0 0 32 26" fill="none" strokeWidth={2.6} strokeLinecap="round">
                  <path d="M4 8H28" stroke={penDash ? OFF : ON} />
                  <path d="M4 18H28" stroke={penDash ? ON : OFF} strokeDasharray="5 5.5" />
                </svg>
              </button>
              <button
                className="r-opt r-hold"
                onPointerDown={() => {
                  // hold: the arrowheads' length
                  endHold()
                  headHold.current.fired = false
                  headHold.current.t = setTimeout(() => {
                    headHold.current = { t: null, fired: true }
                    setSizeEdit(null)
                    setHeadEdit(true)
                  }, 450)
                }}
                onPointerUp={endHold}
                onPointerLeave={endHold}
                onPointerCancel={endHold}
                onContextMenu={(e) => e.preventDefault()}
                onClick={() => {
                  if (headHold.current.fired) {
                    headHold.current.fired = false
                    return
                  }
                  setPenArrow(penArrow === 'none' ? 'end' : penArrow === 'end' ? 'both' : 'none')
                }}
                aria-label="Line ends"
                title="Tap: plain / arrow / double arrow. Hold: arrowhead length"
              >
                <svg width={34} height={32} viewBox="0 0 34 32" fill="none" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 6H29" stroke={penArrow === 'none' ? ON : OFF} />
                  <g stroke={penArrow === 'end' ? ON : OFF}><path d="M5 16H29" /><path d="M24 12L29 16L24 20" /></g>
                  <g stroke={penArrow === 'both' ? ON : OFF}><path d="M5 26H29" /><path d="M24 22L29 26L24 30" /><path d="M10 22L5 26L10 30" /></g>
                </svg>
              </button>
            </>
          )}
          {!graph && tool === 'highlighter' && (
            <>
              {swatches(markColours, markIdx, setMarkIdx, setMarkColours)}
              <span className="r-sep-v" />
              {sizes('highlighter', markSizes, markSizeIdx, setMarkSizeIdx, (v) => <span style={{ width: 18, height: Math.max(3, Math.min(18, 3 + v * 6)), background: markColours[markIdx], opacity: 0.7, borderRadius: 2 }} />)}
              <span className="r-sep-v" />
              {/* freehand (as a pen) or on the text, word by word (as on the laptop): both shown, the one in use in orange */}
              <button className="r-opt" onClick={() => setMarkMode(markMode === 'text' ? 'free' : 'text')} aria-label="Freehand or on the text" title={markMode === 'text' ? 'On the text, word by word (tap: freehand)' : 'Freehand (tap: on the text, word by word)'} data-mode={markMode}>
                <svg width={32} height={26} viewBox="0 0 32 26" fill="none" strokeWidth={2.6} strokeLinecap="round">
                  <path d="M4 9c4-5 7 3 11-1s7-3 13 0" stroke={markMode === 'text' ? OFF : ON} />
                  <path d="M4 19h6M13 19h7M23 19h5" stroke={markMode === 'text' ? ON : OFF} />
                </svg>
              </button>
            </>
          )}
          {!graph && tool === 'eraser' && sizes('eraser', eraserSizes, eraserIdx, setEraserIdx, (v) => <span style={{ width: Math.max(6, Math.min(26, v * 900)), height: Math.max(6, Math.min(26, v * 900)), borderRadius: '50%', border: '1.5px dashed var(--text)' }} />)}
          {!graph && tool === 'laser' &&
            (['dot', 'line'] as const).map((k) => (
              <button key={k} className={`r-size${laserKind === k ? ' on' : ''}`} onClick={() => setLaserKind(k)} aria-label={READER_ICONS[k === 'dot' ? 'laserDot' : 'laserLine'].label} title={READER_ICONS[k === 'dot' ? 'laserDot' : 'laserLine'].label}>
                <RI n={k === 'dot' ? 'laserDot' : 'laserLine'} />
              </button>
            ))}
          {!graph && tool === 'lasso' && (
            <>
              {(['free', 'rect'] as const).map((k) => (
                <button key={k} className={`r-size${lassoKind === k ? ' on' : ''}`} onClick={() => setLassoKind(k)} aria-label={READER_ICONS[k === 'free' ? 'lassoFree' : 'lassoRect'].label} title={READER_ICONS[k === 'free' ? 'lassoFree' : 'lassoRect'].label}>
                  <RI n={k === 'free' ? 'lassoFree' : 'lassoRect'} />
                </button>
              ))}
              <span className="r-sep-v" />
              {(['whole', 'touch'] as const).map((k) => (
                <button key={k} className={`r-size${selMode === k ? ' on' : ''}`} onClick={() => setSelMode(k)} aria-label={READER_ICONS[k === 'whole' ? 'selWhole' : 'selTouch'].label} title={READER_ICONS[k === 'whole' ? 'selWhole' : 'selTouch'].label}>
                  <RI n={k === 'whole' ? 'selWhole' : 'selTouch'} />
                </button>
              ))}
              {clip && (
                <>
                  <span className="r-sep-v" />
                  <button className="r-size" onClick={paste} aria-label="Paste" title="Paste"><RI n="paste" /></button>
                </>
              )}
            </>
          )}
          {!graph && tool === 'text' && [0.016, 0.022, 0.032].map((s) => <button key={s} className={`r-size${textSize === s ? ' on' : ''}`} onClick={() => setTextSize(s)}><span style={{ font: `600 ${10 + s * 300}px var(--font)` }}>A</span></button>)}
          <span className="grow" />
        </div>
      )}
      {drawable && graph && (
        <div className="r-toolbar r-graphbar" data-spec-id="D1.6">
          {(['point', 'edge', 'move', 'label', 'paint', 'delete'] as const).map((g) => (
            <button key={g} className={`r-size${gtool === g ? ' on' : ''}`} onClick={() => { setGtool(g); setPending(null) }} aria-label={READER_ICONS[g].label} title={READER_ICONS[g].label}><RI n={g} /></button>
          ))}
          <span className="r-sep-v" />
          <button className={`r-size${arrows ? ' on' : ''}`} onClick={() => setArrows(!arrows)} aria-label={READER_ICONS.arrow.label} title={READER_ICONS.arrow.label}><RI n="arrow" /></button>
          {/* node and edge size together: five stops, no words; it also resizes the cluster in hand */}
          <span className="r-graph-size" title="Node and edge size (this cluster)">
            <span className="dot" style={{ width: 6, height: 6, background: 'var(--text)' }} />
            <input type="range" min={0} max={GRAPH_SIZES.length - 1} step={1} value={graphStop} onChange={(e) => resizeCluster(Number(e.target.value))} />
            <span className="dot" style={{ width: 14, height: 14, background: 'var(--text)' }} />
            <span className="mono muted" style={{ fontSize: 12, minWidth: 52 }}>{(GRAPH_SIZES[graphStop].r * 2 * pageMm).toFixed(1)} mm</span>
          </span>
          <button className="r-size" onClick={tidyPage} aria-label="Tidy" title="Tidy: even sizes and spacing, same connections"><RI n="tidy" /></button>
          <span className="grow" />
        </div>
      )}
      {find && (
        <div className="r-toolbar">
          <div className="c-search grow" style={{ maxWidth: 420 }}>
            <I n="search" s={16} />
            <input
              autoFocus
              placeholder="Search this paper"
              value={find.q}
              onChange={(e) => {
                const q = e.target.value
                setFind((f) => f && { ...f, q, at: 0, matches: f.pages && q ? search(f.pages, q) : [] })
              }}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || !find.matches.length) return
                const at = (find.at + (e.shiftKey ? find.matches.length - 1 : 1)) % find.matches.length
                setFind({ ...find, at })
                goMatch(find.matches[at])
              }}
            />
          </div>
          <span className="muted mono" style={{ fontSize: 13, minWidth: 60, textAlign: 'center' }}>{!find.pages ? 'reading…' : find.matches.length ? `${find.at + 1} / ${find.matches.length}` : find.q ? 'none' : ''}</span>
          <button className="c-icon" disabled={!find.matches.length} onClick={() => { const at = (find.at + find.matches.length - 1) % find.matches.length; setFind({ ...find, at }); goMatch(find.matches[at]) }} aria-label="Previous">‹</button>
          <button className="c-icon" disabled={!find.matches.length} onClick={() => { const at = (find.at + 1) % find.matches.length; setFind({ ...find, at }); goMatch(find.matches[at]) }} aria-label="Next">›</button>
          <button className="c-icon" onClick={() => setFind(null)} aria-label="Close search"><I n="close" /></button>
        </div>
      )}
      <div className="r-body">
        {/* D1.6: what the graph tool in hand does, floating over the page (the bar has no room for it) */}
        {splitPaper && <div className="r-hint r-hint-split"><RI n="pageSplit" s={16} /> Tap where to split</div>}
        {drawable && graph && (hint || pending) && <div className="r-hint">{pending ? 'Tap the other end' : { point: 'Tap to place a point', edge: 'Tap two points, or drag between them', move: 'Drag a point; its edges follow', label: 'Tap a point or edge to label it', paint: 'Tap a point or edge to paint it the chosen colour', delete: 'Tap a point or edge to delete it' }[gtool]}</div>}
        {sizeEdit && (
          <div className="r-menu" style={{ minWidth: 280 }} title={`On this paper's page (${Math.round(pageMm)} mm wide)`}>
            {sizeEdit.tool === 'eraser' ? (
              <>
                <span className="r-val"><b className="mono">{eraserMm(eraserSizes[sizeEdit.i]).toFixed(1)} mm</b> across</span>
                <input type="range" min={1} max={26} step={0.5} value={eraserMm(eraserSizes[sizeEdit.i])} onChange={(e) => setEraserSizes(eraserSizes.map((v, j) => (j === sizeEdit.i ? Number(e.target.value) / 2 / pageMm : v)))} />
              </>
            ) : sizeEdit.tool === 'pen' ? (
              <>
                <span className="r-val"><b className="mono">{penMm(penSizes[sizeEdit.i]).toFixed(2)} mm</b></span>
                <input type="range" min={0.1} max={3} step={0.01} value={penMm(penSizes[sizeEdit.i])} onChange={(e) => setPenSizes(penSizes.map((v, j) => (j === sizeEdit.i ? Number(e.target.value) / penMm(1) : v)))} />
              </>
            ) : (
              <>
                <span className="r-val"><b className="mono">{markMm(markSizes[sizeEdit.i]).toFixed(1)} mm</b></span>
                <input type="range" min={1} max={12} step={0.1} value={markMm(markSizes[sizeEdit.i])} onChange={(e) => setMarkSizes(markSizes.map((v, j) => (j === sizeEdit.i ? Number(e.target.value) / markMm(1) : v)))} />
              </>
            )}
          </div>
        )}
        {headEdit && (
          <div className="r-menu" style={{ minWidth: 280 }} data-spec-id="D1.3" title="Arrowhead length (new arrows, this pen size)">
            <div className="row-flex" style={{ gap: 8 }}>
              <svg width={30} height={16} viewBox="0 0 30 16" fill="none" stroke="var(--text-2)" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M2 8H27M21 3l6 5-6 5" /></svg>
              <span className="r-val grow"><b className="mono">{headMm.toFixed(1)} mm</b></span>
              <button className="r-size" onClick={() => setPenHead(ARROW_HEAD)} aria-label="Default length" title={`Default (${Math.round(ARROW_HEAD * 100)}%)`} disabled={Math.abs(penHead - ARROW_HEAD) < 0.005}><RI n="reset" s={18} /></button>
            </div>
            <input type="range" min={0.15} max={1.2} step={0.01} value={penHead} onChange={(e) => setPenHead(Number(e.target.value))} />
          </div>
        )}
        {menu && (
          <div className={`r-menu ${menu === 'pages' ? 'r-menu-pages' : 'r-menu-maths'}`} onClick={(e) => e.stopPropagation()}>
            {menu === 'pages' && (
              <div className="r-pagemenu" data-spec-id="D1.3">
                {(['before', 'after', 'split'] as const).map((w) => (
                  <div key={w} className="r-pm-row">
                    <span className="r-pm-ic" title={READER_ICONS[w === 'before' ? 'pageBefore' : w === 'after' ? 'pageAfter' : 'pageSplit'].label}>
                      <RI n={w === 'before' ? 'pageBefore' : w === 'after' ? 'pageAfter' : 'pageSplit'} s={26} />
                    </span>
                    {(['blank', 'lined'] as const).map((pp) => (
                      <button
                        key={pp}
                        className="r-size big"
                        aria-label={`${READER_ICONS[w === 'before' ? 'pageBefore' : w === 'after' ? 'pageAfter' : 'pageSplit'].label}: ${pp}`}
                        title={pp === 'blank' ? 'Blank' : 'Lined'}
                        onClick={() => {
                          setMenu(null)
                          if (w === 'split') {
                            setSplitPaper(pp)
                            setSel(null)
                          } else addPage(w, pageInView(), pp)
                        }}
                      >
                        <RI n={pp === 'blank' ? 'paperBlank' : 'paperLined'} s={26} />
                      </button>
                    ))}
                  </div>
                ))}
                {/* D1.3 Fine Pencil: an experiment (the page reloads) */}
                <button className={`r-menu-row${fineOn() ? ' on' : ''}`} onClick={() => setFine(!fineOn())} title="Finer Pencil positions (test: the page reloads)">
                  <RI n="laserDot" /> Fine Pencil (test)
                </button>
              </div>
            )}
            {menu === 'maths' && (
              <div className="col-flex" style={{ gap: 4, minWidth: 170 }}>
                <button className={`r-menu-row${graph ? ' on' : ''}`} onClick={() => { setGraph(!graph); setGtool('point'); setSel(null); setMenu(null) }}><RI n="graph" /> Graph</button>
              </div>
            )}
          </div>
        )}
        <div className="r-stage-wrap">
        <div ref={stage} className="r-stage" onScroll={onScroll} data-drawing="0" data-tool={drawing ? '1' : '0'} onPointerDown={() => { if (menu) setMenu(null); if (sizeEdit) setSizeEdit(null); if (headEdit) setHeadEdit(false); if (held) setHold(null) }}>
          {err && <div className="c-empty">Can't open this PDF ({err}). It may not be on the laptop yet, or the laptop is away.</div>}
          {!doc && !err && <div className="c-empty">Loading…</div>}
          {doc && (
            <div ref={pagesEl} className="r-pages" style={{ gap: GAP * zoom, padding: `${PAD * zoom}px ${24 * zoom}px ${60 * zoom}px` }}>
              {layout.map((p) => (
                <Page
                  key={`${p.key}${p.clip ? `-${p.piece}` : ''}`}
                  doc={doc}
                  pageKey={p.key}
                  paper={p.inserted?.paper ?? null}
                  clip={p.clip}
                  piece={p.piece}
                  strip={!!p.inserted && isStrip(p.inserted)}
                  joined={p.piece ? GAP * zoom : p.inserted && isStrip(p.inserted) ? GAP * zoom : 0}
                  onStrip={onStrip}
                  onHold={onHold}
                  width={width}
                  zoomed={zoom > 1.2}
                  aspect={aspectOf(p.key)}
                  strokes={strokesBy.get(p.key) ?? NONE_S}
                  objects={objectsBy.get(p.key) ?? NONE_O}
                  hls={hlBy.get(p.key) ?? NONE_H}
                  marks={marks.get(p.key)}
                  live={live && live.page === p.key ? live : null}
                  spring={spring && spring.page === p.key ? spring.fy : null}
                  landing={landing && landing.page === p.key ? landing : null}
                  liveColour={live && live.page === p.key ? penColour : null}
                  selected={selPage === p.key ? selected : null}
                  selBox={selPage === p.key && sel ? bounds(sel.s, strokesBy.get(p.key) ?? [], objectsBy.get(p.key) ?? []) : null}
                  pending={pending}
                  ctl={drawing ? ctl : null}
                  tapTools={graph || tool === 'text' || tool === 'lasso' || splitPaper !== null}
                  stage={stage}
                  onSelAction={onSelAction}
                  hasNodes={!!sel && selObjects.some((o) => o.kind === 'node')}
                  penColour={selPage === p.key ? penColour : null}
                  xmode={selPage === p.key && xmode}
                  thick={selPage === p.key ? thick : true}
                  onXform={onXform}
                />
              ))}
            </div>
          )}
        </div>
        {spring && springDir && (
          <div className={`r-spring-chip ${springDir}`} onClick={springNow} data-spec-id="P4.7">
            <span>{springDir === 'up' ? '↑' : '↓'}</span>
            <I n="spring" s={15} />
            <span>p.{spring.page}</span>
            <span className="x" aria-label="Remove the spring" onClick={(e) => { e.stopPropagation(); setSpring(null) }}><I n="close" s={14} /></span>
          </div>
        )}
        {doc && (
          <PageScrubber
            variant="ipad"
            scroller={stage}
            total={doc.numPages}
            chapters={chapterList}
            placeAt={() => (stage.current ? placeAt(stage.current) : null)}
            yOf={(p) => {
              const sp = stage.current && pageSpan(stage.current, p.page)
              return sp ? sp.top + p.fy * sp.h : null
            }}
            goTo={goChapter}
            onStart={userMoved}
          />
        )}
        </div>
      </div>
      {jump && n > 0 && <JumpSheet order={pages} current={pageInView()} chapters={chapterList} onChapter={(c) => { goChapter({ page: c.page, fy: c.fy ?? 0 }); setJump(false) }} onClose={() => setJump(false)} onGo={(k) => { userMoved(); stage.current?.querySelector(`[data-page="${k}"]`)?.scrollIntoView() }} onInsert={insertPage} onRemove={removePage} />}
      {labelFor && (
        <TextSheet
          title={labelFor.kind === 'edge' ? 'Edge label' : 'Node label'}
          value={'label' in labelFor ? labelFor.label ?? '' : ''}
          hint="Text, or $maths$ (e.g. $v_1$, $w=3$)"
          onClose={() => setLabelFor(null)}
          onSave={(v) => { putObjects([labelFor], [{ ...labelFor, label: v || undefined } as AnnObject]); setLabelFor(null) }}
        />
      )}
      {held && (
        <div className="r-holdmenu" data-spec-id="D1.3" style={{ left: Math.max(8, Math.min(window.innerWidth - 200, held.x - 70)), top: Math.max(8, held.y - 70) }} onPointerDown={(e) => e.stopPropagation()}>
          {(clip || (!!navigator.clipboard && window.isSecureContext)) && (
            <button className="r-selbtn" onClick={() => pasteAt(held)} aria-label="Paste" title="Paste"><RI n="paste" s={20} /></button>
          )}
          <button className="r-selbtn" onClick={() => { setTextAt({ page: held.page, x: held.xy[0], y: held.xy[1] }); setHold(null) }} aria-label="Text" title="Text here"><span style={{ font: '600 17px var(--serif, Georgia)' }}>T</span></button>
          {Number.isInteger(held.page) && (
            <button className="r-selbtn" onClick={() => { addStrip(held.page, held.xy[1], 'blank'); setHold(null) }} aria-label={READER_ICONS.pageSplit.label} title="Space here: a blank strip"><RI n="pageSplit" s={20} /></button>
          )}
        </div>
      )}
      {textAt && (
        <TextSheet
          title={textAt.edit ? 'Edit text' : 'Text'}
          value={textAt.edit && textAt.edit.kind === 'text' ? textAt.edit.text : ''}
          hint="Text, with $maths$ if you like"
          multiline
          onClose={() => setTextAt(null)}
          onSave={(v) => {
            const e = textAt.edit
            if (e && e.kind === 'text') putObjects([e], v ? [{ ...e, text: v }] : [])
            else if (v) putObjects([], [{ id: newId(), kind: 'text', page: textAt.page, x: textAt.x, y: textAt.y, text: v, size: textSize, colour: penColour }])
            setTextAt(null)
          }}
        />
      )}
    </div>
  )
}

/** Items grouped by page; a page whose items are the same as last time keeps the same list (so it isn't redrawn). */
function useByPage<T extends { page: number }>(items: T[]): Map<number, T[]> {
  const prev = useRef(new Map<number, T[]>())
  return useMemo(() => {
    const m = new Map<number, T[]>()
    for (const x of items) {
      const a = m.get(x.page)
      if (a) a.push(x)
      else m.set(x.page, [x])
    }
    for (const [k, a] of m) {
      const old = prev.current.get(k)
      if (old && old.length === a.length && old.every((x, i) => x === a[i])) m.set(k, old)
    }
    prev.current = m
    return m
  }, [items])
}

type SelAction = 'cut' | 'copy' | 'duplicate' | 'delete' | 'colour' | 'tidy' | 'transform' | 'thick' | 'mirrorH' | 'mirrorV'

/** One of the reader's own icons (readerIcons.ts). */
export function RI({ n, s = 22 }: { n: ReaderIconName; s?: number }): ReactNode {
  const ic: ReaderIcon = READER_ICONS[n]
  const w = ic.w ?? 24
  return <svg width={(s * w) / 24} height={s} viewBox={`0 0 ${w} 24`} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden dangerouslySetInnerHTML={{ __html: ic.svg }} />
}

/** The tool row's icons, all one size (the highlighter's detail needs it) */
const TOOL_IC = 26
const NONE_S: InkStroke[] = []
/** Toolbar options: the one in use, the others */
const ON = 'var(--accent)'
const OFF = 'var(--faint)'
const NONE_O: AnnObject[] = []
const NONE_H: Hl[] = []

/** When the Pencil last touched a page (a palm resting while writing mustn't open the held-finger menu). */
let penAt = 0

/** A picture made small enough to keep with the ink: at most 1400 px on its longer side; a PNG stays one (it may be
 *  see-through) unless it's big, otherwise a JPEG on white. */
async function shrinkImage(blob: Blob, max = 1400): Promise<{ src: string; w: number; h: number } | null> {
  const url = URL.createObjectURL(blob)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight))
    const w = Math.max(1, Math.round(img.naturalWidth * k))
    const h = Math.max(1, Math.round(img.naturalHeight * k))
    const cv = document.createElement('canvas')
    cv.width = w
    cv.height = h
    const g = cv.getContext('2d')
    if (!g) return null
    g.drawImage(img, 0, 0, w, h)
    const png = blob.type === 'image/png' ? cv.toDataURL('image/png') : ''
    if (png && png.length < 700_000) return { src: png, w, h }
    g.globalCompositeOperation = 'destination-over'
    g.fillStyle = '#fff'
    g.fillRect(0, 0, w, h)
    return { src: cv.toDataURL('image/jpeg', 0.85), w, h }
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** A held straight line's end, snapped so the line runs at a multiple of 45° when it's within 10° of one (the
 *  angle measured on the page, x and y in the same units); its length is kept. */
function snapLine(a: InkPoint, b: InkPoint, aspect: number): InkPoint {
  const dx = b[0] - a[0]
  const dy = (b[1] - a[1]) * aspect
  const t0 = Math.atan2(dy, dx)
  const t = snap45(t0, (10 * Math.PI) / 180)
  if (t === t0) return b
  const len = Math.hypot(dx, dy)
  const x = a[0] + len * Math.cos(t)
  const y = a[1] + (len * Math.sin(t)) / aspect
  return (b.length > 2 ? [x, y, b[2]!] : [x, y]) as InkPoint
}

/** Is xy near the straight stroke's segment? */
function segNear(pts: InkPoint[], xy: XY, aspect: number, r = 0.012): boolean {
  const [a, b] = pts
  const [px, py, ax, ay, bx, by] = [xy[0], xy[1] * aspect, a[0], a[1] * aspect, b[0], b[1] * aspect]
  const dx = bx - ax
  const dy = by - ay
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy)) < r
}

interface Ctl {
  down(page: number, p: InkPoint): void
  /** cleaned points; `ahead`: on to where the pen is predicted to be (drawn, not kept) */
  move(page: number, pts: InkPoint[], ahead?: InkPoint[]): void
  /** `final`: the whole stroke, smoothed both ways */
  up(page: number, final?: InkPoint[]): void
  /** the page's live painter; returns a detach */
  attach(page: number, paint: Painter): () => void
}

/** D1.3 diagnostics: the Pencil's raw samples for the first few strokes after the reader opens, sent to the laptop
 *  (kept there, outside the research folder) so drawing can be tuned on what this iPad really sends. */
let rawStrokesSent = 0
interface RawLog {
  t0: number
  rows: [number, number, number, number, string][]
  /** when things happened, in ms (performance.now): the pen-down event's delivery after it happened (late) and the
   *  handler's own time (cost); the next two frames after it; the first move events' delivery after their newest
   *  sample, and how many samples each carried. Where the wait at the start of a stroke goes. */
  timing: { late: number; cost: number; frames: number[]; moves: [number, number][] }
}
function sendRawLog(log: RawLog, info: Record<string, unknown>): void {
  if (rawStrokesSent >= 4 || log.rows.length < 3) return
  rawStrokesSent++
  void fetch('/api/inklog', { method: 'POST', headers: headers(), body: JSON.stringify({ ...info, timing: log.timing, ua: navigator.userAgent, dpr: devicePixelRatio, rows: log.rows.slice(0, 4000) }) }).catch(() => undefined)
}

/**
 * Drawing PDF pages: one or two at a time, the page nearest the middle of the screen first. After a zoom every page
 * in reach wanted drawing again at once (zooming out brings the most into reach), and the one in view waited behind
 * the others; now it's drawn first and the rest follow.
 */
interface DrawJob {
  /** how far the page is from the middle of the screen (px; smaller first) */
  dist(): number
  run(): Promise<void>
}
const drawQueue = { running: 0, jobs: new Set<DrawJob>() }
const DRAW_AT_ONCE = 2
function queueDraw(job: DrawJob): () => void {
  drawQueue.jobs.add(job)
  pumpDraws()
  return () => void drawQueue.jobs.delete(job)
}
function pumpDraws(): void {
  while (drawQueue.running < DRAW_AT_ONCE && drawQueue.jobs.size) {
    let best: DrawJob | null = null
    let bd = Infinity
    for (const j of drawQueue.jobs) {
      const d = j.dist()
      if (d < bd) [best, bd] = [j, d]
    }
    if (!best) return
    drawQueue.jobs.delete(best)
    drawQueue.running++
    void best.run().finally(() => {
      drawQueue.running--
      pumpDraws()
    })
  }
}

const Page = memo(function Page({
  doc, pageKey, paper, clip, piece, strip, joined, onStrip, onHold, width, zoomed, aspect, strokes, objects, hls, marks, live, spring, landing, liveColour, selected, selBox, pending, ctl, tapTools, stage, onSelAction, hasNodes, penColour, xmode, thick, onXform
}: {
  doc: PDFDocumentProxy
  pageKey: number
  paper: Inserted['paper'] | null
  /** a piece of a page split by strips: the part shown (top, bottom as fractions of it) */
  clip?: [number, number]
  piece?: number
  /** a strip set into a page (its height dragged with the arrows) */
  strip: boolean
  /** the gap above it closed (px): the pieces of a split page and its strips sit together */
  joined: number
  onStrip: (a: 'resize' | 'remove', key: number, aspect?: number) => void
  /** a finger held still on the page (where, as page fractions, and on screen) */
  onHold: (page: number, xy: XY, x: number, y: number) => void
  width: number
  zoomed: boolean
  aspect: number
  strokes: InkStroke[]
  objects: AnnObject[]
  hls: Hl[]
  marks?: { r: [number, number, number, number]; cur: boolean }[]
  /** a drag in progress on this page (ink, the eraser and the lasso are painted, not passed here) */
  live: Live | null
  /** P4.7: the spring on this page (how far down), and where a spring back landed (a brief flash) */
  spring?: number | null
  landing?: { fy: number; key: number } | null
  liveColour: string | null
  selected: Set<string> | null
  selBox: [number, number, number, number] | null
  pending: string | null
  ctl: Ctl | null
  tapTools: boolean
  stage: React.RefObject<HTMLDivElement | null>
  onSelAction: (a: SelAction) => void
  hasNodes: boolean
  /** the colour the selection's Colour button gives (on the page with the selection) */
  penColour: string | null
  /** Transform's handles are on the selection */
  xmode: boolean
  thick: boolean
  onXform: (m: Affine | null, done: boolean, turn?: number) => void
}): ReactNode {
  const box = useRef<HTMLDivElement>(null)
  /** the piece's frame, when it's a piece or a strip (the page inside it is whole, shifted up) */
  const frame = useRef<HTMLDivElement>(null)
  // the strip's ×: asks first; a tap anywhere else is "no"
  const [askRemove, setAskRemove] = useState(false)
  const ask = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!askRemove) return
    const away = (e: PointerEvent): void => void (!ask.current?.contains(e.target as globalThis.Node | null) && setAskRemove(false))
    document.addEventListener('pointerdown', away, true)
    return () => document.removeEventListener('pointerdown', away, true)
  }, [askRemove])
  const holder = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const height = Math.round(width * aspect)
  /** a strip's height while its arrows are dragged */
  const [dragH, setDragH] = useState<number | null>(null)
  const stripDrag = useRef<{ id: number; y: number; h: number } | null>(null)
  const framed = !!clip || strip
  const shownH = clip ? Math.round((clip[1] - clip[0]) * height) : (dragH ?? height)
  const off = clip ? Math.round(clip[0] * height) : 0
  const isPdf = paper === null
  const touch = useRef<{ id: number; x: number; y: number; t: number; held?: boolean } | null>(null)
  const holdT = useRef(0)

  useEffect(() => {
    const el = frame.current ?? box.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { root: stage.current, rootMargin: zoomed ? '30% 30%' : '100% 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [stage, zoomed])
  useEffect(() => {
    const h = holder.current
    if (!near || !h || !isPdf) return
    // As sharp as the screen needs (capped, so a page zoomed far in doesn't take all the memory)
    const css = width * width * aspect
    const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt((zoomed ? 15_000_000 : 5_000_000) / css))
    const want = width * dpr
    // Zooming out: the drawing already there is sharp enough, shown smaller, so it isn't drawn again (unless it's
    // much bigger than needed, when it's redrawn smaller to free the memory, behind the pages that need drawing)
    const old = h.firstElementChild as HTMLCanvasElement | null
    if (old && old.width >= want * 0.97 && old.width <= want * 2.6) return
    let cancelled = false
    let task: { cancel(): void; promise: Promise<void> } | null = null
    const fresh = document.createElement('canvas')
    const spare = !!old && old.width > want
    const dequeue = queueDraw({
      dist: () => {
        const el = box.current
        const st = stage.current
        if (!el || !st) return Infinity
        const r = el.getBoundingClientRect()
        const s = st.getBoundingClientRect()
        const d = Math.abs(r.top + r.height / 2 - (s.top + s.height / 2))
        // a page in view comes first; a sharp-enough page being redrawn smaller comes last
        return (r.bottom > s.top && r.top < s.bottom ? 0 : d) + (spare ? 1e6 : 0)
      },
      run: () =>
        cancelled
          ? Promise.resolve()
          : doc
              .getPage(Math.round(pageKey))
              .then((page) => {
                if (cancelled) return
                const base = page.getViewport({ scale: 1 })
                const vp = page.getViewport({ scale: (width / base.width) * dpr })
                fresh.width = Math.round(vp.width)
                fresh.height = Math.round(vp.height)
                task = page.render({ canvas: fresh, viewport: vp } as never) as unknown as { cancel(): void; promise: Promise<void> }
                return task.promise.then(() => {
                  if (cancelled) return
                  const prev = h.firstElementChild as HTMLCanvasElement | null
                  h.replaceChildren(fresh)
                  if (prev) {
                    prev.width = 0
                    prev.height = 0
                  }
                  setFailed(null)
                })
              })
              .catch((e: Error) => {
                if (cancelled || e?.name === 'RenderingCancelledException') return
                setFailed(e?.message ?? String(e))
                reportError(`reader: draw page ${pageKey}`, e)
              })
    })
    return () => {
      cancelled = true
      dequeue()
      task?.cancel()
      if (!fresh.parentElement) {
        fresh.width = 0
        fresh.height = 0
      }
    }
  }, [near, doc, pageKey, width, zoomed, isPdf])
  useEffect(() => {
    if (near) return
    const old = holder.current?.firstElementChild as HTMLCanvasElement | null
    if (old) {
      old.width = 0
      old.height = 0
      holder.current?.replaceChildren()
    }
  }, [near])

  const pt = (e: { clientX: number; clientY: number; pointerType: string; pressure: number }): InkPoint => {
    const r = box.current!.getBoundingClientRect()
    const x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))
    const y = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))
    return e.pointerType === 'pen' && e.pressure > 0 ? [x, y, Math.round(e.pressure * 1000) / 1000] : [x, y]
  }
  const draws = (e: React.PointerEvent): boolean => !!ctl && (e.pointerType === 'pen' || e.pointerType === 'mouse')
  const flag = (on: boolean): void => void stage.current?.setAttribute('data-drawing', on ? '1' : '0')

  // ------------------------------------------------------------------------------------------ the pen, as it draws
  // The stroke in progress: its filter (cleans the samples), where the page was when the pen landed (it can't move
  // while drawing: the Pencil doesn't scroll), and the raw samples for diagnostics (the first few strokes).
  const pen = useRef<{ f: PenFilter; r: DOMRect; log: RawLog | null; pencil: boolean } | null>(null)
  // pressure when it's the Pencil (decided by the event, not each in-between sample: Safari's have had quirks)
  const sample = (e: PointerEvent, r: DOMRect, pencil: boolean): RawSample => ({ t: e.timeStamp, x: e.clientX - r.left, y: e.clientY - r.top, p: pencil && e.pressure > 0 ? e.pressure : undefined })
  const norm = (o: [number, number, number?], r: DOMRect): InkPoint => {
    const x = Math.max(0, Math.min(1, o[0] / r.width))
    const y = Math.max(0, Math.min(1, o[1] / r.height))
    return o[2] === undefined ? [x, y] : [x, y, Math.round(o[2] * 1000) / 1000]
  }
  const logRow = (log: RawLog | null, e: PointerEvent, src: string): void => {
    if (log && log.rows.length < 4000) log.rows.push([Math.round((e.timeStamp - log.t0) * 100) / 100, e.clientX, e.clientY, Math.round(e.pressure * 1000) / 1000, src])
  }
  // The live painter: the stroke being drawn goes into the live SVG above the page's ink; when it's saved, it stays
  // until React has drawn it with the others (the layout effect below), so it never blinks.
  const liveSvg = useRef<SVGSVGElement>(null)
  const clearing = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    if (!ctl) return
    return ctl.attach(pageKey, (what) => {
      const svg = liveSvg.current
      if (!svg) return
      if (clearing.current) clearTimeout(clearing.current)
      clearing.current = null
      if (what === 'commit') clearing.current = setTimeout(() => paintLive(svg, null, aspect), 300)
      else paintLive(svg, what, aspect)
    })
  }, [ctl, pageKey, aspect])
  useLayoutEffect(() => {
    if (!clearing.current || !liveSvg.current) return
    clearTimeout(clearing.current)
    clearing.current = null
    paintLive(liveSvg.current, null, aspect)
  }, [strokes])

  const liveShape = ((): ReactNode => {
    if (!live || !liveColour) return null
    if (live.kind === 'edge') return <line x1={live.from[0] * width} y1={live.from[1] * height} x2={live.to[0] * width} y2={live.to[1] * height} stroke={liveColour} strokeWidth={2} strokeDasharray="4 4" />
    return null
  })()
  const shift = live && (live.kind === 'move' || live.kind === 'node') ? live.d : null
  const movingNode = live?.kind === 'node' ? live.id : null
  const xm = live?.kind === 'xform' ? live.m : null
  // While transforming: the selection as it will be
  const xf = useMemo(() => {
    if (!xm || !selected) return null
    const s = { strokes: strokes.filter((x) => selected.has(x.id)).map((x) => x.id), objects: objects.filter((x) => selected.has(x.id)).map((x) => x.id) }
    const t = transformed(s, strokes, objects, xm, aspect, thick)
    return { s: new Map(t.strokes.map((x) => [x.id, x])), o: new Map(t.objects.map((x) => [x.id, x])) }
  }, [xm, selected, strokes, objects, aspect, thick])
  // While moving: the selection (or the node and its edges) drawn shifted, the rest as is
  const shownObjects = useMemo(() => {
    if (xf) return objects.map((o) => xf.o.get(o.id) ?? o)
    if (!shift) return objects
    return objects.map((o) => ((o.kind === 'node' || o.kind === 'text') && (movingNode ? o.id === movingNode : selected?.has(o.id)) ? ({ ...o, x: o.x + shift[0], y: o.y + shift[1] } as AnnObject) : o))
  }, [objects, shift, movingNode, selected, xf])
  const shownStrokes = useMemo(() => {
    if (xf) return strokes.map((s) => xf.s.get(s.id) ?? s)
    return strokes
  }, [strokes, xf])
  const sb = selBox && shift && !movingNode ? [selBox[0] + shift[0], selBox[1] + shift[1], selBox[2] + shift[0], selBox[3] + shift[1]] : selBox

  const body = (
    <div ref={box} className="r-page" data-page={framed ? undefined : pageKey} style={framed ? { width, height, position: 'absolute', left: 0, top: -off, boxShadow: 'none' } : { width, height }}>
      <div ref={holder} className="r-canvas" />
      {spring != null && (
        <div className="r-spring-mark" style={{ top: `${spring * 100}%` }}>
          <span className="r-spring-tag"><I n="spring" s={14} /></span>
        </div>
      )}
      {landing && <div key={landing.key} className="r-spring-landing" style={{ top: `${landing.fy * 100}%` }} />}
      {failed && <span className="r-failed">Couldn't draw this page: {failed}</span>}
      <svg
        className="ink"
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        style={{ touchAction: 'pan-x pan-y' }}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          if (e.pointerType === 'touch') {
            // A finger scrolls; a quick tap still works for taps (graph, text, lasso actions); held still, the menu
            // (not a palm: a wide touch, or one while the Pencil is writing or just after, never opens it)
            const at = { id: e.pointerId, x: e.clientX, y: e.clientY, t: Date.now(), held: false }
            touch.current = at
            clearTimeout(holdT.current)
            if (e.width > 40 || Date.now() - penAt < 1500) return
            holdT.current = window.setTimeout(() => {
              if (touch.current !== at || !box.current || pen.current || Date.now() - penAt < 1500) return
              at.held = true
              const p = pt({ clientX: at.x, clientY: at.y, pointerType: 'touch', pressure: 0 })
              onHold(pageKey, [p[0], p[1]], at.x, at.y)
            }, 520)
            return
          }
          if (e.pointerType === 'pen') penAt = Date.now()
          if (!ctl) return
          if (!draws(e)) return
          ;(e.target as Element).setPointerCapture(e.pointerId)
          flag(true)
          const r = box.current!.getBoundingClientRect()
          const ne = e.nativeEvent
          const now = performance.now()
          const log: RawLog | null = rawStrokesSent < 4 ? { t0: ne.timeStamp, rows: [], timing: { late: r2(now - ne.timeStamp), cost: 0, frames: [], moves: [] } } : null
          logRow(log, ne, 'd')
          const f = new PenFilter()
          const pencil = e.pointerType === 'pen'
          pen.current = { f, r, log, pencil }
          ctl.down(pageKey, norm(f.push(sample(ne, r, pencil)) ?? [ne.clientX - r.left, ne.clientY - r.top], r))
          if (log) {
            log.timing.cost = r2(performance.now() - now)
            requestAnimationFrame(() => {
              log.timing.frames.push(r2(performance.now() - now))
              requestAnimationFrame(() => void log.timing.frames.push(r2(performance.now() - now)))
            })
          }
        }}
        onPointerMove={(e) => {
          const tc = touch.current
          if (e.pointerType === 'touch' && tc && tc.id === e.pointerId && Math.hypot(e.clientX - tc.x, e.clientY - tc.y) > 10) clearTimeout(holdT.current)
          // only while the pen is down (a hovering Pencil sends moves too)
          const pn = pen.current
          if (!ctl || !pn || !draws(e)) return
          // The Pencil's in-between samples (240 a second; a slow movement can come with none listed, then it's just
          // the event), cleaned: repeats dropped, the pixel steps smoothed
          const ne = e.nativeEvent
          const co = ne.getCoalescedEvents?.() as PointerEvent[] | undefined
          const evs = co && co.length ? co : [ne]
          if (pn.log && pn.log.timing.moves.length < 4) pn.log.timing.moves.push([r2(performance.now() - evs[evs.length - 1].timeStamp), evs.length])
          const pts: InkPoint[] = []
          for (const ev of evs) {
            logRow(pn.log, ev, evs === co ? 'c' : 'e')
            const o = pn.f.push(sample(ev, pn.r, pn.pencil))
            if (o) pts.push(norm(o, pn.r))
          }
          // On to where the nib will be when this frame shows: the curve the pen is on, carried on a little (less on
          // small, squiggly writing, where a guess would stray). Drawn, not kept. Safari's own guess, when it gives
          // one, is only logged: it comes and goes between events, and is a straight line.
          const pr = ne.getPredictedEvents?.() as PointerEvent[] | undefined
          if (pr && pr.length) logRow(pn.log, pr[pr.length - 1], 'p')
          const ah = pn.f.predict()
          const ahead = ah.length ? ah.map((o) => norm(o, pn.r)) : undefined
          if (pts.length || ahead) ctl.move(pageKey, pts, ahead)
        }}
        onPointerUp={(e) => {
          const t = touch.current
          if (e.pointerType === 'touch') {
            touch.current = null
            clearTimeout(holdT.current)
            if (ctl && tapTools && t && !t.held && t.id === e.pointerId && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 8 && Date.now() - t.t < 450) {
              ctl.down(pageKey, pt(e))
              ctl.up(pageKey)
            }
            return
          }
          if (e.pointerType === 'pen') penAt = Date.now()
          if (!ctl) return
          flag(false)
          const pn = pen.current
          pen.current = null
          if (!pn) return ctl.up(pageKey)
          logRow(pn.log, e.nativeEvent, 'u')
          pn.f.push(sample(e.nativeEvent, pn.r, pn.pencil))
          // the whole stroke, smoothed both ways now it's all known
          const final = settle(pn.f.samples).map((o) => norm(o, pn.r))
          if (pn.log) sendRawLog(pn.log, { fine: fineActive(), page: [Math.round(pn.r.width), Math.round(pn.r.height)], kept: pn.f.samples.length, dropped: pn.f.dropped })
          ctl.up(pageKey, final)
        }}
        onPointerCancel={() => {
          clearTimeout(holdT.current)
          touch.current = null
          pen.current = null
          flag(false)
          ctl?.up(pageKey)
        }}
      >
        {paper && <Paper paper={paper} w={width} h={height} strip={strip} />}
        {hls.flatMap((h) => mergeRects(h.rects).map(padBlock).map(([x, y, w, hh], i) => <rect key={`${h.id}-${i}`} x={x * width} y={y * height} width={w * width} height={hh * height} fill={h.colour} opacity={0.35} />))}
        {live?.kind === 'texthl' && live.rects.map(padBlock).map(([x, y, w, hh], i) => <rect key={`live-${i}`} x={x * width} y={y * height} width={w * width} height={hh * height} fill={live.colour} opacity={0.35} />)}
        {marks?.map((m, i) => <rect key={`m${i}`} x={m.r[0] * width - 1} y={m.r[1] * height - 1} width={m.r[2] * width + 2} height={m.r[3] * height + 2} fill={m.cur ? 'rgba(242,165,65,.45)' : 'rgba(255,230,0,.35)'} rx={2} />)}
        <AnnShapes strokes={shownStrokes} objects={shownObjects} w={width} h={height} aspect={aspect} selected={selected ?? undefined} pending={pending} shift={shift && !movingNode && !xf ? shift : undefined} />
        {liveShape}
        {sb && !xm && <rect x={sb[0] * width - 6} y={sb[1] * height - 6} width={(sb[2] - sb[0]) * width + 12} height={(sb[3] - sb[1]) * height + 12} fill="none" stroke="#2B5DA8" strokeWidth={1.5} strokeDasharray="6 5" rx={4} />}
      </svg>
      {/* what's being drawn: its own layer, painted directly (stroke space, stretched to the page) */}
      <svg ref={liveSvg} className={`ink-live${near ? ' near' : ''}`} width={width} height={height} viewBox={`0 0 ${INK_BASE_WIDTH} ${baseHeight(aspect)}`} preserveAspectRatio="none" />
      {selBox && !shift && !xm && (
        // The actions run when the finger or Pencil lifts off the button (not on "click": a Pencil tap on iPad, or a tap
        // right after the lasso closes, doesn't always make one)
        <div className="r-selbar" style={{ left: Math.max(0, selBox[0] * width), top: Math.max(0, selBox[1] * height - (xmode ? 74 : 54)) }} onPointerDown={(e) => e.stopPropagation()}>
          {(['cut', 'copy', 'duplicate', 'colour', 'transform', ...(hasNodes ? ['tidy'] : []), 'delete'] as SelAction[]).map((a) => (
            <button
              key={a}
              className={`r-selbtn${a === 'transform' && xmode ? ' on' : ''}${a === 'delete' ? ' bad' : ''}`}
              aria-label={a === 'colour' ? 'Colour' : READER_ICONS[a as ReaderIconName].label}
              title={a === 'colour' ? 'Colour: the pen colour in use' : READER_ICONS[a as ReaderIconName].label}
              onPointerUp={(e) => { e.stopPropagation(); onSelAction(a) }}
            >
              {a === 'colour' ? <span className="r-selcol" style={{ background: penColour ?? 'var(--text)' }} /> : <RI n={a as ReaderIconName} s={20} />}
            </button>
          ))}
          {xmode && (
            <>
              <span className="r-sep-v" style={{ margin: '0 2px' }} />
              {(['thick', 'mirrorH', 'mirrorV'] as const).map((a) => (
                <button key={a} className={`r-selbtn${a === 'thick' && thick ? ' on' : ''}`} aria-label={READER_ICONS[a].label} title={a === 'thick' ? `${READER_ICONS.thick.label}: ${thick ? 'on' : 'off'}` : READER_ICONS[a].label} aria-pressed={a === 'thick' ? thick : undefined} onPointerUp={(e) => { e.stopPropagation(); onSelAction(a) }}>
                  <RI n={a} s={20} />
                </button>
              ))}
            </>
          )}
        </div>
      )}
      {xmode && selBox && !shift && <XformHandles box={selBox} width={width} height={height} aspect={aspect} m={xm} turn={live?.kind === 'xform' ? live.turn : undefined} page={box} onXform={onXform} />}
      {!framed && <span className="r-num">{isPdf ? pageKey : '+'}</span>}
    </div>
  )
  if (!framed) return body
  return (
    <div ref={frame} className={`r-piece${strip ? ' strip' : ''}`} data-page={pageKey} data-piece={piece} style={{ width, height: shownH, marginTop: joined ? -joined : undefined }}>
      {body}
      {/* while the strip is dragged taller, its paper carries on below (the page itself is redrawn on lift) */}
      {strip && paper && dragH !== null && dragH > height && (
        <svg className="r-strip-ext" width={width} height={dragH} aria-hidden>
          <clipPath id={`ext-${pageKey}`}><rect x={0} y={height} width={width} height={dragH - height} /></clipPath>
          <g clipPath={`url(#ext-${pageKey})`}><Paper paper={paper} w={width} h={dragH} strip /></g>
        </svg>
      )}
      {piece === 0 && <span className="r-num">{pageKey}</span>}
      {strip && (
        <>
          {/* the strip's height: drag the arrows (what's on it keeps its place) */}
          <span
            className="r-strip-h"
            aria-label="Strip height"
            onPointerDown={(e) => {
              e.stopPropagation()
              ;(e.target as Element).setPointerCapture(e.pointerId)
              stripDrag.current = { id: e.pointerId, y: e.clientY, h: height }
              setDragH(height)
            }}
            onPointerMove={(e) => {
              const d = stripDrag.current
              if (!d || d.id !== e.pointerId) return
              setDragH(Math.round(Math.max(width * 0.05, Math.min(width * 1.6, d.h + e.clientY - d.y))))
            }}
            onPointerUp={(e) => {
              const d = stripDrag.current
              stripDrag.current = null
              if (!d || d.id !== e.pointerId) return
              const h = Math.max(width * 0.05, Math.min(width * 1.6, d.h + e.clientY - d.y))
              onStrip('resize', pageKey, h / width)
              setDragH(null)
            }}
            onPointerCancel={() => {
              stripDrag.current = null
              setDragH(null)
            }}
          >
            <RI n="resize" s={18} />
          </span>
          {askRemove ? (
            // An "are you sure" first: the × is small and easy to hit by accident (Undo also brings it back)
            <div ref={ask} className="r-strip-ask" onPointerDown={(e) => e.stopPropagation()}>
              <span>Remove strip and contents?</span>
              <button className="r-strip-yes" aria-label="Remove" title="Remove" onPointerUp={(e) => { e.stopPropagation(); setAskRemove(false); onStrip('remove', pageKey) }}><RI n="delete" s={20} /></button>
              <button className="r-strip-no" aria-label="Cancel" title="Cancel" onPointerUp={(e) => { e.stopPropagation(); setAskRemove(false) }}><I n="close" s={18} /></button>
            </div>
          ) : (
            <button className="r-strip-x" aria-label="Remove this strip" title="Remove this strip (and what's on it)" onPointerUp={(e) => { e.stopPropagation(); setAskRemove(true) }}>
            <I n="close" s={14} />
          </button>
          )}
        </>
      )}
    </div>
  )
})

type Handle = 'tl' | 'tr' | 'bl' | 'br' | 't' | 'b' | 'l' | 'r' | 'turn'
const HANDLES: Handle[] = ['tl', 't', 'tr', 'r', 'br', 'b', 'bl', 'l', 'turn']
const PADX = 6

/**
 * D1.3 Transform: handles on the selection. Corners scale it evenly (from the opposite corner), the sides in one
 * direction (from the opposite side), the round handle below turns it (snapping to 45°). Shown as it will be while
 * dragged; saved when let go. Works with the Pencil or a finger.
 */
function XformHandles({ box, width, height, aspect, m, turn, page, onXform }: { box: [number, number, number, number]; width: number; height: number; aspect: number; m: Affine | null; turn?: number; page: React.RefObject<HTMLDivElement | null>; onXform: (m: Affine | null, done: boolean, turn?: number) => void }): ReactNode {
  const drag = useRef<{ h: Handle; id: number; m: Affine | null; turn?: number } | null>(null)
  const [active, setActive] = useState<Handle | null>(null)
  // the selection in square units (x: page widths, y: page heights × aspect)
  const [X0, Y0, X1, Y1] = [box[0], box[1] * aspect, box[2], box[3] * aspect]
  const [cx, cy] = [(X0 + X1) / 2, (Y0 + Y1) / 2]
  const px = (x: number, y: number): XY => [x * width, (y / aspect) * height]
  const at = (e: React.PointerEvent): XY => {
    const r = page.current!.getBoundingClientRect()
    return [(e.clientX - r.left) / r.width, ((e.clientY - r.top) / r.height) * aspect]
  }
  const clampK = (k: number): number => Math.max(0.05, Math.min(20, k))
  const matrix = (h: Handle, [x, y]: XY): { m: Affine; turn?: number } => {
    const w = X1 - X0
    const hh = Y1 - Y0
    if (h === 'turn') {
      const t = snap45(Math.atan2(y - cy, x - cx) - Math.atan2(Y1 + 1 - cy, 0))
      return { m: turnAbout(t, cx, cy), turn: t }
    }
    if (h.length === 2) {
      // a corner: even scaling from the opposite corner, by how far along the diagonal the pen is
      const [ax, ay] = [h[1] === 'l' ? X1 : X0, h[0] === 't' ? Y1 : Y0]
      const [dx, dy] = [(h[1] === 'l' ? X0 : X1) - ax, (h[0] === 't' ? Y0 : Y1) - ay]
      const d2 = dx * dx + dy * dy
      if (d2 < 1e-8) return { m: scaleAbout(1, 1, 0, 0) }
      const k = clampK(((x - ax) * dx + (y - ay) * dy) / d2)
      return { m: scaleAbout(k, k, ax, ay) }
    }
    if (h === 'l' || h === 'r') {
      if (w < 1e-4) return { m: scaleAbout(1, 1, 0, 0) }
      const k = clampK(h === 'r' ? (x - X0) / w : (X1 - x) / w)
      return { m: scaleAbout(k, 1, h === 'r' ? X0 : X1, 0) }
    }
    if (hh < 1e-4) return { m: scaleAbout(1, 1, 0, 0) }
    const k = clampK(h === 'b' ? (y - Y0) / hh : (Y1 - y) / hh)
    return { m: scaleAbout(1, k, 0, h === 'b' ? Y0 : Y1) }
  }
  // where each handle sits (page px), on the padded box
  const [l, t, r, b] = [box[0] * width - PADX, box[1] * height - PADX, box[2] * width + PADX, box[3] * height + PADX]
  const spot: Record<Handle, XY> = {
    tl: [l, t], t: [(l + r) / 2, t], tr: [r, t], r: [r, (t + b) / 2], br: [r, b], b: [(l + r) / 2, b], bl: [l, b], l: [l, (t + b) / 2], turn: [(l + r) / 2, b + 34]
  }
  const outline = m ? [[X0, Y0], [X1, Y0], [X1, Y1], [X0, Y1]].map(([x, y]) => px(...mapXY(m, x, y))) : null
  return (
    <div className="r-xf">
      {outline && (
        <svg className="r-xf-outline" width={width} height={height}>
          <polygon points={outline.map((p) => p.join(',')).join(' ')} fill="none" stroke="#2B5DA8" strokeWidth={1.5} strokeDasharray="6 5" />
          {turn !== undefined && (
            <text x={px(cx, cy)[0]} y={px(cx, cy)[1]} textAnchor="middle" dominantBaseline="middle" className="r-xf-deg">{Math.round((turn * 180) / Math.PI)}°</text>
          )}
        </svg>
      )}
      {/* all stay mounted (the one being dragged holds the pen); while dragging, only it shows, where the pen has it */}
      {HANDLES.map((h) => {
        const p = m && h === active ? px(...mapXY(m, spot[h][0] / width, (spot[h][1] / height) * aspect)) : spot[h]
        return (
          <span
            key={h}
            className={`r-xh ${h}${m && h !== active ? ' hidden' : ''}`}
            style={{ left: p[0], top: p[1] }}
            aria-label={h === 'turn' ? 'Turn' : h.length === 2 ? 'Scale' : 'Stretch'}
            onPointerDown={(e) => {
              e.stopPropagation()
              ;(e.target as Element).setPointerCapture(e.pointerId)
              drag.current = { h, id: e.pointerId, m: null }
              setActive(h)
            }}
            onPointerMove={(e) => {
              const d = drag.current
              if (!d || d.id !== e.pointerId) return
              const { m: next, turn: tn } = matrix(d.h, at(e))
              d.m = next
              d.turn = tn
              onXform(next, false, tn)
            }}
            onPointerUp={(e) => {
              const d = drag.current
              drag.current = null
              setActive(null)
              if (!d || d.id !== e.pointerId) return
              onXform(d.m, true)
            }}
            onPointerCancel={() => {
              drag.current = null
              setActive(null)
              onXform(null, true)
            }}
          >
            {h === 'turn' && <RI n="rotate" s={16} />}
          </span>
        )
      })}
    </div>
  )
}

function TextSheet({ title, value, hint, multiline, onSave, onClose }: { title: string; value: string; hint: string; multiline?: boolean; onSave: (v: string) => void; onClose: () => void }): ReactNode {
  const [v, setV] = useState(value)
  return (
    <Sheet title={title} onClose={onClose}>
      {multiline ? (
        <textarea className="c-fld" autoFocus style={{ minHeight: 100 }} value={v} onChange={(e) => setV(e.target.value)} placeholder={hint} />
      ) : (
        <input className="c-fld" autoFocus value={v} onChange={(e) => setV(e.target.value)} placeholder={hint} onKeyDown={(e) => e.key === 'Enter' && onSave(v.trim())} />
      )}
      <div className="row-flex">
        {value && <button className="btn big grow" style={{ color: 'var(--bad)' }} onClick={() => onSave('')}>Remove</button>}
        <button className="btn big pri grow" onClick={() => onSave(v.trim())}>Save</button>
      </div>
    </Sheet>
  )
}

function JumpSheet({ order, current, chapters, onChapter, onClose, onGo, onInsert, onRemove }: { order: { key: number; inserted?: Inserted }[]; current: number; chapters: Chapter[]; onChapter: (c: Chapter) => void; onClose: () => void; onGo: (k: number) => void; onInsert: (after: number, paper: Inserted['paper']) => void; onRemove: (k: number) => void }): ReactNode {
  const [i, setI] = useState(Math.max(0, order.findIndex((p) => p.key === current)))
  const p = order[i]
  return (
    <Sheet title="Pages" onClose={onClose}>
      {chapters.length > 0 && (
        <>
          <span className="label">Chapters</span>
          <div className="r-chapters">
            {chapters.map((c, k) => (
              <button key={k} className={`r-chapter d${Math.min(c.depth, 2)}`} onClick={() => onChapter(c)}>
                <span className="grow">{c.title}</span>
                <span className="pg">{c.page}</span>
              </button>
            ))}
          </div>
          <span className="label">Page</span>
        </>
      )}
      <input type="range" min={0} max={order.length - 1} value={i} onChange={(e) => setI(Number(e.target.value))} />
      <div className="row-flex" style={{ gap: 8 }}>
        <span className="grow">Page {i + 1} of {order.length}{p?.inserted ? ` · inserted (${p.inserted.paper})` : ''}</span>
        <button className="btn pri big" onClick={() => { onGo(p.key); onClose() }}>Go</button>
      </div>
      <span className="label">Insert a page after this one</span>
      <div className="row-flex" style={{ gap: 8 }}>
        {(['blank', 'lined', 'grid'] as const).map((paper) => <button key={paper} className="btn grow" onClick={() => { onInsert(p.key, paper); onClose() }}>{{ blank: 'Blank', lined: 'Lined', grid: 'Squared' }[paper]}</button>)}
      </div>
      {p?.inserted && <button className="btn" style={{ color: 'var(--bad)' }} onClick={() => { onRemove(p.key); onClose() }}>Remove this inserted page (and what's on it)</button>}
    </Sheet>
  )
}
