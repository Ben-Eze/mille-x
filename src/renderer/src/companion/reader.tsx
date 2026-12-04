// D1.3 · The iPad reader, laid out like GoodNotes (fewer buttons): a tool row with the current tool's colours and
// sizes beside it (tap the tool again for all its settings). Pen (four colours you set, solid or dashed, thickness;
// straight lines and arrows), highlighter (colour, size), eraser, lasso (rectangle or freeform: copy, duplicate,
// delete, move), text boxes, search, and Maths › Graph mode: points, edges (tap two nodes, or drag between them;
// empty space makes a node, as Fusion's lines do), move (edges follow), labels ($maths$), colour, Tidy. Hold the pen
// still for a moment at the end of a stroke and it becomes a straight line. Insert blank, lined or squared pages
// between the PDF's (page menu).
//
// One finger scrolls; two fingers pinch and pan together (the pages are transformed during the gesture and redrawn
// sharp when it ends); the Pencil draws. Ink and page objects sync as operations merged by id (DS.2) and are drawn
// the same on the laptop (components/AnnLayer.tsx).
//
// Drawing has to keep up with the Pencil (GoodNotes is the bar): its samples are cleaned as they come
// (shared/penInput.ts), and the stroke being drawn (the eraser's ring, the lasso) is painted straight into the
// page's own live SVG, with no React render at all until the pen lifts. The line is drawn a little ahead, to where
// the nib is going (less on small, squiggly writing). While the feel is being tuned, Tune (pen tool) shows sliders
// for it, with their values (inkTune.ts).
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
// The compatibility build: iPad Safari lacks some of what the modern build expects, and fails without a word.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { AnnObject, InkPoint, InkStroke } from '@shared/types'
import { GRAPH_SIZES, bounds, cluster, dist, duplicated, edgeAt, insertKey, lassoSelect, moved, newId, nodeAt, pageOrder, rectPoly, tidy, type Edge, type Inserted, type Node, type Selection } from '@shared/graph'
import { AnnShapes, Paper, baseHeight, paintLive, type LivePaint } from '@/components/AnnLayer'
import { PenFilter, settle, type RawSample } from '@shared/penInput'
import { ARROW_HEAD, INK_BASE_WIDTH, arrowArm, strokeWidth } from '@shared/ink'
import { TUNE_DEFAULT, TUNE_GROUPS, filterOptions, predictOptions, setTune, settleK, shown, tune, tuneLine, type InkTune } from './inkTune'
import { matchRects, search, textIndex, type Match, type PageText } from '../panes/reader/find'
import { authed, fetchCached, headers, pdfUrl, reportError, useCmp } from './state'
import { I, Seg, Sheet, SyncDot } from './ui'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

type Tool = 'pen' | 'highlighter' | 'eraser' | 'lasso' | 'text'
type GraphTool = 'point' | 'edge' | 'move' | 'label' | 'paint' | 'delete'
type XY = [number, number]
const ZOOM_MIN = 0.6
const ZOOM_MAX = 4
const GAP = 18
const PAD = 20
const HOLD_MS = 700
interface Hl {
  id: string
  page: number
  rects: [number, number, number, number][]
  colour: string
}
/** One undoable change: each stroke/object before and after (null = didn't exist / removed). */
interface Change {
  s: [InkStroke | null, InkStroke | null][]
  o: [AnnObject | null, AnnObject | null][]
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
const PAINTED = new Set<Live['kind']>(['ink', 'eraser', 'lasso'])
/** A page's live painter: what to paint, or 'commit' (the stroke is being saved: clear once it's drawn below). */
type Painter = (what: LivePaint | null | 'commit') => void
const livePaint = (l: Live): LivePaint | null =>
  l.kind === 'ink'
    ? { kind: 'stroke', s: { ...l.style, points: l.ahead?.length && !l.straight ? [...l.points, ...l.ahead] : l.points, shape: l.straight ? 'line' : undefined, v: 2 } }
    : l.kind === 'eraser'
      ? { kind: 'ring', x: l.at[0], y: l.at[1], r: l.r }
      : l.kind === 'lasso'
        ? { kind: 'lasso', poly: l.poly }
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
const pathLen = (pts: InkPoint[]): number => pts.reduce((a, p, i) => (i ? a + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0)

export function Reader({ id, annotated: startAnnotated = false, onSide }: { id: string; annotated?: boolean; onSide?: () => void }): ReactNode {
  const item = useCmp((s) => s.remote?.library.find((i) => i.id === id) ?? s.remote?.reading.find((r) => r.id === id))
  const hasAnnotated = !!(item && 'annotated' in item && item.annotated)
  const [annotated, setAnnotated] = useState(startAnnotated && hasAnnotated)
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [aspect, setAspect] = useState<number[]>([])
  const [err, setErr] = useState<string | null>(null)
  const [strokes, setStrokes] = useState<InkStroke[]>([])
  const [objects, setObjects] = useState<AnnObject[]>([])
  const [hls, setHls] = useState<Hl[]>([])
  // Tools and their settings (remembered on this iPad)
  const [tool, setTool] = useState<Tool>('pen')
  const [penColours, setPenColours] = useState<string[]>(() => load('millex.penColours', ['#1F1F1F', '#2B5DA8', '#C0392B', '#1E8449']))
  const [penIdx, setPenIdx] = useState(0)
  // Three size presets per tool: tap one to use it, tap it again to change it
  const [penSizes, setPenSizes] = useState<number[]>(() => load('millex.penSizes', [0.6, 1, 1.8]))
  const [penSizeIdx, setPenSizeIdx] = useState(1)
  const penWidth = penSizes[penSizeIdx] ?? 1
  const [penDash, setPenDash] = useState(false)
  const [penArrow, setPenArrow] = useState<'none' | 'end' | 'both'>('none')
  /** arrowheads' length (share of the first heads'); hold the arrow button to change it */
  const [penHead, setPenHead] = useState<number>(() => load('millex.penHead', ARROW_HEAD))
  const [headEdit, setHeadEdit] = useState(false)
  const headHold = useRef<{ t: ReturnType<typeof setTimeout> | null; fired: boolean }>({ t: null, fired: false })
  // D1.3 (temporary): the pen's feel, tuned with sliders on this iPad
  const [tuneVals, setTuneVals] = useState<InkTune>(() => ({ ...TUNE_DEFAULT, ...load<Partial<InkTune>>('millex.inkTune', {}) }))
  const [tuning, setTuning] = useState(false)
  const [tuneSent, setTuneSent] = useState<string | null>(null)
  setTune(tuneVals)
  const lookRev = `${tuneVals.thinning}|${tuneVals.streamline}|${tuneVals.smoothing}`
  /** the first page's width in mm (sizes are shown in mm on it, as GoodNotes does); A4 until it's known */
  const [pageMm, setPageMm] = useState(210)
  const [markColours, setMarkColours] = useState<string[]>(() => load('millex.markColours', ['#F7D046', '#7FD18B', '#F59CC0', '#8EC5FF']))
  const [markIdx, setMarkIdx] = useState(0)
  const [markSizes, setMarkSizes] = useState<number[]>(() => load('millex.markSizes', [0.6, 1, 1.6]))
  const [markSizeIdx, setMarkSizeIdx] = useState(1)
  const markSize = markSizes[markSizeIdx] ?? 1
  const [eraserSizes, setEraserSizes] = useState<number[]>(() => load('millex.eraserSizes', [0.008, 0.016, 0.032]))
  const [eraserIdx, setEraserIdx] = useState(1)
  const eraserR = eraserSizes[eraserIdx] ?? 0.016
  const [sizeEdit, setSizeEdit] = useState<{ tool: 'pen' | 'highlighter' | 'eraser'; i: number } | null>(null)
  const [lassoKind, setLassoKind] = useState<'rect' | 'free'>('free')
  const [textSize, setTextSize] = useState(0.022)
  const [graph, setGraph] = useState(false)
  const [gtool, setGtool] = useState<GraphTool>('point')
  /** D1.6: node and edge size together, one of five stops; the slider also resizes the cluster in hand */
  const [graphStop, setGraphStop] = useState(2)
  const [activeNode, setActiveNode] = useState<string | null>(null)
  const [arrows, setArrows] = useState(false)
  const [menu, setMenu] = useState<'maths' | null>(null)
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
  const painters = useRef(new Map<number, Painter>())
  const setL = (v: Live | null, saving = false): void => {
    const prev = liveRef.current
    liveRef.current = v
    if (prev && PAINTED.has(prev.kind) && !(v && PAINTED.has(v.kind) && v.page === prev.page)) painters.current.get(prev.page)?.(saving ? 'commit' : null)
    if (v && PAINTED.has(v.kind)) painters.current.get(v.page)?.(livePaint(v))
    const state = v && !PAINTED.has(v.kind) ? v : null
    if (state !== liveState.current) {
      liveState.current = state
      setLive(state)
    }
  }
  const [labelFor, setLabelFor] = useState<AnnObject | null>(null)
  const [textAt, setTextAt] = useState<{ page: number; x: number; y: number; edit?: AnnObject } | null>(null)
  // View
  const [zoom, setZoom] = useState(1)
  const [fit, setFit] = useState(800)
  const [current, setCurrent] = useState(1)
  const [jump, setJump] = useState(false)
  const [gn, setGn] = useState(false)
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
  const queueInk = useCmp((s) => s.queueInk)
  const say = useCmp((s) => s.say)
  const placeKey = `millex.page:${id}:${annotated ? 'gn' : 'pdf'}`

  useEffect(() => save('millex.penColours', penColours), [penColours])
  useEffect(() => save('millex.markColours', markColours), [markColours])
  useEffect(() => save('millex.penSizes', penSizes), [penSizes])
  useEffect(() => save('millex.markSizes', markSizes), [markSizes])
  useEffect(() => save('millex.eraserSizes', eraserSizes), [eraserSizes])
  useEffect(() => save('millex.penHead', penHead), [penHead])
  useEffect(() => save('millex.inkTune', Object.fromEntries(Object.entries(tuneVals).filter(([k, v]) => Math.abs(v - TUNE_DEFAULT[k as keyof InkTune]) > 1e-9))), [tuneVals])

  // Load the PDF, its ink and page objects, and the laptop's highlights (they belong to the original).
  useEffect(() => {
    let cancelled = false
    setDoc(null)
    setErr(null)
    pdfjs
      .getDocument({ url: pdfUrl(id, annotated) })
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
    fetch(`/api/annot/${id}`, { headers: headers() })
      .then((r) => r.json())
      .then((a: { ink: InkStroke[]; objects: AnnObject[] }) => {
        if (cancelled) return
        setStrokes(a.ink ?? [])
        setObjects(a.objects ?? [])
      })
      .catch(() => undefined)
    void fetchCached<Hl[]>(`/api/ann/${id}`).then((h) => !cancelled && setHls(h ?? []))
    return () => {
      cancelled = true
    }
  }, [id, annotated])

  useEffect(() => {
    if (!stage.current) return
    const ro = new ResizeObserver(([e]) => setFit(Math.max(300, Math.min(1100, e.contentRect.width - 48))))
    ro.observe(stage.current)
    return () => ro.disconnect()
  }, [])
  const width = Math.round(fit * zoom)

  // Pages in reading order (the PDF's and inserted ones), and what's on each
  const inserted = useMemo(() => objects.filter((o): o is Inserted => o.kind === 'page'), [objects])
  const order = useMemo(() => (doc ? pageOrder(doc.numPages, annotated ? [] : inserted) : []), [doc, inserted, annotated])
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
  const onScroll = (): void => {
    const el = stage.current
    if (!el) return
    let cur = order[0]?.key ?? 1
    for (const p of el.querySelectorAll<HTMLElement>('[data-page]')) if (p.offsetTop - el.scrollTop < el.clientHeight / 2) cur = Number(p.dataset.page)
    if (cur !== current) {
      setCurrent(cur)
      localStorage.setItem(placeKey, String(cur))
    }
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
    const start = (e: TouchEvent): void => {
      // The Pencil mustn't scroll; but a Pencil tap on a button (the lasso's Copy, Delete…) must still click it
      if (stylus(e)) return void (!(e.target as Element).closest?.('button, input, label, .r-selbar') && e.preventDefault())
      if (e.touches.length !== 2 || !pagesEl.current) return
      e.preventDefault()
      const m0 = mid(e)
      const r = pagesEl.current.getBoundingClientRect()
      pinch.current = { d0: span(e), m0, q: [m0[0] - r.left, m0[1] - r.top], z0: zoomRef.current, k: 1, m: m0 }
    }
    const move = (e: TouchEvent): void => {
      if (stylus(e)) return void (!(e.target as Element).closest?.('button, input, label, .r-selbar') && e.preventDefault())
      const p = pinch.current
      if (!p || e.touches.length !== 2) return
      e.preventDefault()
      p.k = clampZoom(p.z0 * (span(e) / p.d0)) / p.z0
      p.m = mid(e)
      show(p)
    }
    const end = (e: TouchEvent): void => {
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
  }
  useLayoutEffect(settle, [zoom])

  // ---------------------------------------------------------------------------------------------- changes and undo
  const apply = useCallback(
    (c: Change, record = true): void => {
      if (!c.s.length && !c.o.length) return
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
        remove: [...oAfter].filter(([, a]) => !a).map(([i]) => i)
      })
      if (record) {
        undo.current.push(c)
        redo.current = []
        bump((x) => x + 1)
      }
    },
    [id, queueInk]
  )
  const invert = (c: Change): Change => ({ s: c.s.map(([b, a]) => [a, b]), o: c.o.map(([b, a]) => [a, b]) })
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
  const st = useRef({ tool, graph, gtool, sel, pending, strokesBy, objectsBy, penColours, penIdx, penWidth, penDash, penArrow, penHead, markColours, markIdx, markSize, lassoKind, graphStop, arrows, aspectOf, textSize, eraserR })
  st.current = { tool, graph, gtool, sel, pending, strokesBy, objectsBy, penColours, penIdx, penWidth, penDash, penArrow, penHead, markColours, markIdx, markSize, lassoKind, graphStop, arrows, aspectOf, textSize, eraserR }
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
        if (c.tool === 'pen' || c.tool === 'highlighter') {
          hold.current.at = xy
          const hl = c.tool === 'highlighter'
          const style: InkStyle = hl
            ? { tool: 'highlighter', colour: c.markColours[c.markIdx], width: c.markSize }
            : { tool: 'pen', colour: c.penColours[c.penIdx], width: c.penWidth, dash: c.penDash ? true : undefined, arrow: c.penArrow !== 'none' ? c.penArrow : undefined, head: c.penArrow !== 'none' ? c.penHead : undefined }
          setL({ page, kind: 'ink', points: [p], style })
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
        if (l.kind === 'ink') {
          if (l.straight) return pts.length ? setL({ ...l, points: [l.points[0], last] }) : undefined
          // Hold still ~0.7 s → a straight line (GoodNotes); moving restarts the wait
          if (pts.length && dist(hold.current.at, xy, 1) > 0.004) {
            hold.current.at = xy
            if (hold.current.t) clearTimeout(hold.current.t)
            hold.current.t = setTimeout(() => {
              const cur = liveRef.current
              if (cur && cur.kind === 'ink' && !cur.straight && pathLen(cur.points) > 0.03) setL({ ...cur, straight: true, ahead: undefined, points: [cur.points[0], cur.points[cur.points.length - 1]] })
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
        if (l.kind === 'edge') return setL({ ...l, to: xy })
        if (l.kind === 'lasso') return setL(l.rect ? { ...l, poly: rectPoly(l.rect, xy) } : { ...l, poly: [...l.poly, xy] })
        if (l.kind === 'move' || l.kind === 'node') return setL({ ...l, d: [xy[0] - l.from[0], xy[1] - l.from[1]] })
      },
      up(page: number, final?: InkPoint[]): void {
        if (hold.current.t) clearTimeout(hold.current.t)
        hold.current.t = null
        const c = st.current
        const l = liveRef.current
        // A stroke being saved stays painted until it's drawn below with the others (no flicker)
        const saving = !!l && l.kind === 'ink' && l.page === page && (l.straight || l.points.length >= 2)
        setL(null, saving)
        if (!l || l.page !== page) return
        const objs = c.objectsBy.get(page) ?? []
        const a = c.aspectOf(page)
        const nodes = objs.filter((o): o is Node => o.kind === 'node')
        const base = { id: newId(), page, created: new Date().toISOString(), device: 'ipad' }
        if (l.kind === 'ink') {
          if (!saving) return
          // the finished stroke: smoothed both ways now that the whole of it is known (the page hands it over)
          const points = l.straight ? [l.points[0], l.points[l.points.length - 1]] : final && final.length >= 2 ? final : l.points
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
          const s = lassoSelect(l.poly, c.strokesBy.get(page) ?? [], objs)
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
        if (o) putObjects(withEdges([o]), [])
      }
    }
  /** Stable handlers for the pages (so a page that isn't being drawn on doesn't redraw), calling the current logic */
  const ctl = useMemo<Ctl>(
    () => ({
      down: (pg, p) => impl.current.down(pg, p),
      move: (pg, pts, ahead) => impl.current.move(pg, pts, ahead),
      up: (pg, final) => impl.current.up(pg, final),
      attach: (pg, paint) => {
        painters.current.set(pg, paint)
        return () => void (painters.current.get(pg) === paint && painters.current.delete(pg))
      }
    }),
    []
  )

  // ---------------------------------------------------------------------------------------------- selection actions
  const selPage = sel?.page
  const selStrokes = sel ? (strokesBy.get(sel.page) ?? []).filter((s) => sel.s.strokes.includes(s.id)) : []
  const selObjects = sel ? (objectsBy.get(sel.page) ?? []).filter((o) => sel.s.objects.includes(o.id)) : []
  const copySel = (): void => {
    if (!sel) return
    setClip({ strokes: selStrokes, objects: selObjects, page: sel.page })
    say('Copied · Paste is in the lasso tool')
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
  const insertPage = (after: number, paper: Inserted['paper']): void => {
    const key = insertKey(after, order.map((p) => p.key))
    putObjects([], [{ id: newId(), kind: 'page', page: key, paper, aspect: aspectOf(after) }])
    setTimeout(() => stage.current?.querySelector(`[data-page="${key}"]`)?.scrollIntoView({ behavior: 'smooth' }), 120)
  }
  const removePage = (key: number): void => {
    const p = inserted.find((x) => x.page === key)
    if (!p) return
    apply({ s: (strokesBy.get(key) ?? []).map((x) => [x, null]), o: [p, ...(objectsBy.get(key) ?? [])].map((x) => [x, null]) })
  }

  const penColour = penColours[penIdx]
  const selAct = useRef<(a: 'copy' | 'duplicate' | 'delete' | 'colour' | 'tidy') => void>(() => undefined)
  selAct.current = (a) => (a === 'copy' ? copySel() : a === 'duplicate' ? duplicateSel() : a === 'delete' ? deleteSel() : a === 'colour' ? colourSel(penColour) : tidyPage())
  const onSelAction = useCallback((a: 'copy' | 'duplicate' | 'delete' | 'colour' | 'tidy') => selAct.current(a), [])
  const n = order.length
  const curIndex = Math.max(1, order.findIndex((p) => p.key === current) + 1)
  const selected = useMemo(() => new Set([...(sel?.s.strokes ?? []), ...(sel?.s.objects ?? [])]), [sel])
  const drawable = !annotated
  const pickTool = (t: Tool): void => {
    setTool(t)
    setMenu(null)
    setSizeEdit(null)
    setGraph(false)
    if (t !== 'lasso') setSel(null)
  }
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
  // Sizes in mm on the paper's page (as GoodNotes gives them), so favourite sizes can be remembered as numbers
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
        {hasAnnotated && <Seg options={['pdf', 'gn'] as const} value={annotated ? 'gn' : 'pdf'} onChange={(v) => setAnnotated(v === 'gn')} labels={{ pdf: 'Original', gn: 'GoodNotes' }} />}
        <button className="c-icon" onClick={() => setFind(find ? null : { q: '', matches: [], at: 0, pages: null })} aria-label="Search"><I n="search" /></button>
        <button className="c-icon" disabled={!undo.current.length} onClick={undoOne} aria-label="Undo"><I n="undo" /></button>
        <button className="c-icon" disabled={!redo.current.length} onClick={redoOne} aria-label="Redo"><I n="redo" /></button>
        {n > 0 && <button className="btn mono" onClick={() => setJump(true)}>{curIndex} / {n}</button>}
        {/* temporary, while the pen's feel is tuned */}
        {drawable && <button className={`btn${tuning ? ' pri' : ''}`} onClick={() => setTuning(!tuning)} title="Sliders for how the pen feels (temporary)">Tune</button>}
        <button className="btn" onClick={() => setGn(true)}>GoodNotes</button>
        <SyncDot text={false} />
      </div>
      {drawable && (
        <div className="r-toolbar">
          <button className={`r-tool${!graph && tool === 'pen' ? ' on' : ''}`} onClick={() => pickTool('pen')} aria-label="Pen"><I n="pen" /></button>
          <button className={`r-tool${!graph && tool === 'highlighter' ? ' on' : ''}`} onClick={() => pickTool('highlighter')} aria-label="Highlighter"><I n="marker" /></button>
          <button className={`r-tool${!graph && tool === 'eraser' ? ' on' : ''}`} onClick={() => pickTool('eraser')} aria-label="Eraser"><I n="eraser" /></button>
          <button className={`r-tool${!graph && tool === 'lasso' ? ' on' : ''}`} onClick={() => (tool === 'lasso' && !graph ? setLassoKind(lassoKind === 'rect' ? 'free' : 'rect') : pickTool('lasso'))} aria-label="Lasso" title="Tap again: rectangle / freeform"><LassoIcon rect={lassoKind === 'rect'} /></button>
          <button className={`r-tool${!graph && tool === 'text' ? ' on' : ''}`} onClick={() => pickTool('text')} aria-label="Text"><span style={{ font: '600 18px var(--serif, Georgia)' }}>T</span></button>
          <button className={`r-tool wide${graph ? ' on' : ''}`} onClick={() => setMenu(menu === 'maths' ? null : 'maths')} aria-label="Maths">∑ ▾</button>
          <span className="r-sep-v" />
          {/* the current tool's colours and sizes, beside it (GoodNotes) */}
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
            </>
          )}
          {!graph && tool === 'eraser' && sizes('eraser', eraserSizes, eraserIdx, setEraserIdx, (v) => <span style={{ width: Math.max(6, Math.min(26, v * 900)), height: Math.max(6, Math.min(26, v * 900)), borderRadius: '50%', border: '1.5px dashed var(--text)' }} />)}
          {!graph && tool === 'lasso' && (
            <>
              <Seg options={['free', 'rect'] as const} value={lassoKind} onChange={setLassoKind} labels={{ free: 'Freeform', rect: 'Rectangle' }} />
              {clip && <button className="btn" onClick={paste}>Paste</button>}
            </>
          )}
          {!graph && tool === 'text' && [0.016, 0.022, 0.032].map((s) => <button key={s} className={`r-size${textSize === s ? ' on' : ''}`} onClick={() => setTextSize(s)}><span style={{ font: `600 ${10 + s * 300}px var(--font)` }}>A</span></button>)}
          <span className="grow" />
        </div>
      )}
      {drawable && graph && (
        <div className="r-toolbar r-graphbar" data-spec-id="D1.6">
          {(['point', 'edge', 'move', 'label', 'paint', 'delete'] as const).map((g) => (
            <button key={g} className={`btn sm${gtool === g ? ' pri' : ''}`} onClick={() => { setGtool(g); setPending(null) }}>{{ point: '● Point', edge: '— Edge', move: '✥ Move', label: 'Aa Label', paint: '◐ Paint', delete: '✕ Delete' }[g]}</button>
          ))}
          <span className="r-sep-v" />
          <button className={`btn sm${arrows ? ' pri' : ''}`} onClick={() => setArrows(!arrows)} title="New edges with arrowheads (a directed graph)">→</button>
          {/* node and edge size together: five stops, no words; it also resizes the cluster in hand */}
          <span className="r-graph-size" title="Node and edge size (this cluster)">
            <span className="dot" style={{ width: 6, height: 6, background: 'var(--text)' }} />
            <input type="range" min={0} max={GRAPH_SIZES.length - 1} step={1} value={graphStop} onChange={(e) => resizeCluster(Number(e.target.value))} />
            <span className="dot" style={{ width: 14, height: 14, background: 'var(--text)' }} />
            <span className="mono muted" style={{ fontSize: 12, minWidth: 64 }}>node {(GRAPH_SIZES[graphStop].r * 2 * pageMm).toFixed(1)} mm</span>
          </span>
          <button className="btn sm" onClick={tidyPage} title="Even node sizes and spacing, same connections (the selection, or this page)">Tidy</button>
          <button className="btn sm" onClick={() => { setGraph(false); setPending(null) }}>Done</button>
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
        {drawable && graph && <div className="r-hint">{pending ? 'Tap the other end' : { point: 'Tap to place a point', edge: 'Tap two points, or drag between them', move: 'Drag a point; its edges follow', label: 'Tap a point or edge to label it', paint: 'Tap a point or edge to paint it the chosen colour', delete: 'Tap a point or edge to delete it' }[gtool]}</div>}
        {sizeEdit && (
          <div className="r-menu" style={{ minWidth: 300 }}>
            {sizeEdit.tool === 'eraser' ? (
              <>
                <span className="label">Eraser size {sizeEdit.i + 1}</span>
                <span className="r-val"><b className="mono">{eraserMm(eraserSizes[sizeEdit.i]).toFixed(1)} mm</b> across</span>
                <input type="range" min={1} max={26} step={0.5} value={eraserMm(eraserSizes[sizeEdit.i])} onChange={(e) => setEraserSizes(eraserSizes.map((v, j) => (j === sizeEdit.i ? Number(e.target.value) / 2 / pageMm : v)))} />
              </>
            ) : sizeEdit.tool === 'pen' ? (
              <>
                <span className="label">Pen size {sizeEdit.i + 1}</span>
                <span className="r-val"><b className="mono">{penMm(penSizes[sizeEdit.i]).toFixed(2)} mm</b></span>
                <input type="range" min={0.1} max={3} step={0.01} value={penMm(penSizes[sizeEdit.i])} onChange={(e) => setPenSizes(penSizes.map((v, j) => (j === sizeEdit.i ? Number(e.target.value) / penMm(1) : v)))} />
              </>
            ) : (
              <>
                <span className="label">Highlighter size {sizeEdit.i + 1}</span>
                <span className="r-val"><b className="mono">{markMm(markSizes[sizeEdit.i]).toFixed(1)} mm</b></span>
                <input type="range" min={1} max={12} step={0.1} value={markMm(markSizes[sizeEdit.i])} onChange={(e) => setMarkSizes(markSizes.map((v, j) => (j === sizeEdit.i ? Number(e.target.value) / markMm(1) : v)))} />
              </>
            )}
            <span className="muted" style={{ fontSize: 12 }}>On this paper's page ({Math.round(pageMm)} mm wide)</span>
            <button className="btn sm" style={{ alignSelf: 'flex-end' }} onClick={() => setSizeEdit(null)}>Done</button>
          </div>
        )}
        {headEdit && (
          <div className="r-menu" style={{ minWidth: 300 }} data-spec-id="D1.3">
            <span className="label">Arrowhead length</span>
            <span className="r-val"><b className="mono">{headMm.toFixed(1)} mm</b> <span className="muted">· {Math.round(penHead * 100)}% of the first heads</span></span>
            <input type="range" min={0.15} max={1.2} step={0.01} value={penHead} onChange={(e) => setPenHead(Number(e.target.value))} />
            <span className="muted" style={{ fontSize: 12 }}>For new arrows; the length is for the pen size in use</span>
            <div className="row-flex" style={{ gap: 8, justifyContent: 'flex-end' }}>
              <button className="btn sm ghost" onClick={() => setPenHead(ARROW_HEAD)}>Default ({Math.round(ARROW_HEAD * 100)}%)</button>
              <button className="btn sm" onClick={() => setHeadEdit(false)}>Done</button>
            </div>
          </div>
        )}
        {tuning && (
          // D1.3, temporary: stays open while you write, so a change can be tried at once
          <div className="r-tune" data-spec-id="D1.3" onPointerDown={(e) => e.stopPropagation()}>
            <div className="r-tune-head">
              <strong>Pen feel</strong>
              <span className="grow" />
              <button className="btn sm ghost" onClick={() => setTuneVals({ ...TUNE_DEFAULT })}>Reset all</button>
              <button className="btn sm" onClick={() => setTuning(false)}>Close</button>
            </div>
            {TUNE_GROUPS.map((g) => (
              <div key={g.title} className="r-tune-group">
                <span className="label">{g.title}</span>
                {g.sliders.map((sl) => (
                  <label key={sl.key} className="r-tune-row">
                    <span className="r-tune-name">
                      {sl.label}
                      <b className={`mono${Math.abs(tuneVals[sl.key] - TUNE_DEFAULT[sl.key]) > 1e-9 ? ' changed' : ''}`}>{shown(sl, tuneVals[sl.key])}</b>
                    </span>
                    <input type="range" min={sl.min} max={sl.max} step={sl.step} value={tuneVals[sl.key]} onChange={(e) => setTuneVals({ ...tuneVals, [sl.key]: Number(e.target.value) })} />
                    <span className="muted r-tune-hint">{sl.hint} · default {shown(sl, TUNE_DEFAULT[sl.key])}</span>
                  </label>
                ))}
              </div>
            ))}
            <div className="r-tune-foot">
              <span className="mono r-tune-line">{tuneLine(tuneVals)}</span>
              <button
                className="btn sm pri"
                onClick={() => {
                  setTuneSent('sending…')
                  void sendTune(tuneVals, { pen: { sizesMm: penSizes.map((v) => Math.round(penMm(v) * 100) / 100), headPct: Math.round(penHead * 100) }, pageMm: Math.round(pageMm) }).then((ok) => setTuneSent(ok ? 'sent; your next 8 strokes go too' : "couldn't reach the laptop"))
                }}
              >
                Send to laptop
              </button>
              {tuneSent && <span className="muted" style={{ fontSize: 12 }}>{tuneSent}</span>}
            </div>
          </div>
        )}
        {menu && (
          <div className="r-menu" onClick={(e) => e.stopPropagation()}>
            {menu === 'maths' && (
              <div className="col-flex" style={{ gap: 6, minWidth: 220 }}>
                <span className="label">Maths modes</span>
                <button className={`btn${graph ? ' pri' : ''}`} onClick={() => { setGraph(!graph); setGtool('point'); setSel(null); setMenu(null) }}>Graph mode {graph ? '(on)' : ''}</button>
                <span className="muted" style={{ fontSize: 12 }}>Points, edges, labels and Tidy. More modes later.</span>
              </div>
            )}
            <button className="btn sm ghost" style={{ alignSelf: 'flex-end' }} onClick={() => setMenu(null)}>Done</button>
          </div>
        )}
        <div ref={stage} className="r-stage" onScroll={onScroll} data-drawing="0" onPointerDown={() => { if (menu) setMenu(null); if (sizeEdit) setSizeEdit(null); if (headEdit) setHeadEdit(false) }}>
          {err && <div className="c-empty">Can't open this PDF ({err}). It may not be on the laptop yet, or the laptop is away.</div>}
          {!doc && !err && <div className="c-empty">Loading…</div>}
          {doc && (
            <div ref={pagesEl} className="r-pages" style={{ gap: GAP * zoom, padding: `${PAD * zoom}px ${24 * zoom}px ${60 * zoom}px` }}>
              {order.map((p) => (
                <Page
                  key={`${annotated}-${p.key}`}
                  doc={doc}
                  pageKey={p.key}
                  paper={p.inserted?.paper ?? null}
                  width={width}
                  zoomed={zoom > 1.2}
                  aspect={aspectOf(p.key)}
                  strokes={annotated ? NONE_S : strokesBy.get(p.key) ?? NONE_S}
                  objects={annotated ? NONE_O : objectsBy.get(p.key) ?? NONE_O}
                  hls={annotated ? NONE_H : hlBy.get(p.key) ?? NONE_H}
                  marks={marks.get(p.key)}
                  live={live && live.page === p.key ? live : null}
                  liveColour={live && live.page === p.key ? penColour : null}
                  selected={selPage === p.key ? selected : null}
                  selBox={selPage === p.key && sel ? bounds(sel.s, strokesBy.get(p.key) ?? [], objectsBy.get(p.key) ?? []) : null}
                  pending={pending}
                  ctl={drawable ? ctl : null}
                  tapTools={graph || tool === 'text' || tool === 'lasso'}
                  stage={stage}
                  onSelAction={onSelAction}
                  hasNodes={!!sel && selObjects.some((o) => o.kind === 'node')}
                  lookRev={lookRev}
                />
              ))}
            </div>
          )}
        </div>
      </div>
      {jump && n > 0 && <JumpSheet order={order} current={current} onClose={() => setJump(false)} onGo={(k) => stage.current?.querySelector(`[data-page="${k}"]`)?.scrollIntoView()} onInsert={insertPage} onRemove={removePage} />}
      {gn && <GoodNotesSheet id={id} onClose={() => setGn(false)} />}
      {labelFor && (
        <TextSheet
          title={labelFor.kind === 'edge' ? 'Edge label' : 'Node label'}
          value={'label' in labelFor ? labelFor.label ?? '' : ''}
          hint="Text, or $maths$ (e.g. $v_1$, $w=3$)"
          onClose={() => setLabelFor(null)}
          onSave={(v) => { putObjects([labelFor], [{ ...labelFor, label: v || undefined } as AnnObject]); setLabelFor(null) }}
        />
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

const NONE_S: InkStroke[] = []
/** Toolbar options: the one in use, the others */
const ON = 'var(--accent)'
const OFF = 'var(--faint)'
const NONE_O: AnnObject[] = []
const NONE_H: Hl[] = []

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
/** how many strokes to send (the tuning panel asks for more) */
let rawBudget = 4
interface RawLog {
  t0: number
  rows: [number, number, number, number, string][]
}
function sendRawLog(log: RawLog, info: Record<string, unknown>): void {
  if (rawStrokesSent >= rawBudget || log.rows.length < 3) return
  rawStrokesSent++
  void fetch('/api/inklog', { method: 'POST', headers: headers(), body: JSON.stringify({ ...info, tune, ua: navigator.userAgent, dpr: devicePixelRatio, rows: log.rows.slice(0, 4000) }) }).catch(() => undefined)
}
/** The tuning panel's values to the laptop (beside the raw strokes), and the next 8 strokes' samples with them. */
function sendTune(t: InkTune, extra: Record<string, unknown>): Promise<boolean> {
  rawBudget = rawStrokesSent + 8
  return fetch('/api/inklog', { method: 'POST', headers: headers(), body: JSON.stringify({ kind: 'tune', tune: t, line: tuneLine(t), ...extra, rows: [] }) })
    .then((r) => r.ok)
    .catch(() => false)
}

const Page = memo(function Page({
  doc, pageKey, paper, width, zoomed, aspect, strokes, objects, hls, marks, live, liveColour, selected, selBox, pending, ctl, tapTools, stage, onSelAction, hasNodes, lookRev
}: {
  doc: PDFDocumentProxy
  pageKey: number
  paper: Inserted['paper'] | null
  width: number
  zoomed: boolean
  aspect: number
  strokes: InkStroke[]
  objects: AnnObject[]
  hls: Hl[]
  marks?: { r: [number, number, number, number]; cur: boolean }[]
  /** a drag in progress on this page (ink, the eraser and the lasso are painted, not passed here) */
  live: Live | null
  liveColour: string | null
  selected: Set<string> | null
  selBox: [number, number, number, number] | null
  pending: string | null
  ctl: Ctl | null
  tapTools: boolean
  stage: React.RefObject<HTMLDivElement | null>
  onSelAction: (a: 'copy' | 'duplicate' | 'delete' | 'colour' | 'tidy') => void
  hasNodes: boolean
  /** changes when the tuning panel changes how lines are drawn (they're drawn again) */
  lookRev?: string
}): ReactNode {
  const box = useRef<HTMLDivElement>(null)
  const holder = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const height = Math.round(width * aspect)
  const isPdf = paper === null
  const touch = useRef<{ id: number; x: number; y: number; t: number } | null>(null)

  useEffect(() => {
    const el = box.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { root: stage.current, rootMargin: zoomed ? '30% 30%' : '100% 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [stage, zoomed])
  useEffect(() => {
    const h = holder.current
    if (!near || !h || !isPdf) return
    let cancelled = false
    let task: { cancel(): void; promise: Promise<void> } | null = null
    const fresh = document.createElement('canvas')
    doc
      .getPage(Math.round(pageKey))
      .then((page) => {
        if (cancelled) return
        const base = page.getViewport({ scale: 1 })
        const css = width * width * aspect
        const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt((zoomed ? 15_000_000 : 5_000_000) / css))
        const vp = page.getViewport({ scale: (width / base.width) * dpr })
        fresh.width = Math.round(vp.width)
        fresh.height = Math.round(vp.height)
        task = page.render({ canvas: fresh, viewport: vp } as never) as unknown as { cancel(): void; promise: Promise<void> }
        return task.promise.then(() => {
          if (cancelled) return
          const old = h.firstElementChild as HTMLCanvasElement | null
          h.replaceChildren(fresh)
          if (old) {
            old.width = 0
            old.height = 0
          }
          setFailed(null)
        })
      })
      .catch((e: Error) => {
        if (cancelled || e?.name === 'RenderingCancelledException') return
        setFailed(e?.message ?? String(e))
        reportError(`reader: draw page ${pageKey}`, e)
      })
    return () => {
      cancelled = true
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
  // While moving: the selection (or the node and its edges) drawn shifted, the rest as is
  const shownObjects = useMemo(() => {
    if (!shift) return objects
    return objects.map((o) => ((o.kind === 'node' || o.kind === 'text') && (movingNode ? o.id === movingNode : selected?.has(o.id)) ? ({ ...o, x: o.x + shift[0], y: o.y + shift[1] } as AnnObject) : o))
  }, [objects, shift, movingNode, selected])
  const shownStrokes = useMemo(() => {
    if (!shift || movingNode || !selected) return strokes
    return strokes.map((s) => (selected.has(s.id) ? { ...s, points: s.points.map((p) => [p[0] + shift[0], p[1] + shift[1]] as InkPoint) } : s))
  }, [strokes, shift, movingNode, selected])
  const sb = selBox && shift && !movingNode ? [selBox[0] + shift[0], selBox[1] + shift[1], selBox[2] + shift[0], selBox[3] + shift[1]] : selBox

  return (
    <div ref={box} className="r-page" data-page={pageKey} style={{ width, height }}>
      <div ref={holder} className="r-canvas" />
      {failed && <span className="r-failed">Couldn't draw this page: {failed}</span>}
      <svg
        className="ink"
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        style={{ touchAction: 'pan-x pan-y' }}
        onPointerDown={(e) => {
          if (!ctl) return
          if (e.pointerType === 'touch') {
            // A finger scrolls; a quick tap still works for taps (graph, text, lasso actions)
            if (tapTools) touch.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: Date.now() }
            return
          }
          if (!draws(e)) return
          ;(e.target as Element).setPointerCapture(e.pointerId)
          flag(true)
          const r = box.current!.getBoundingClientRect()
          const ne = e.nativeEvent
          const log: RawLog | null = rawStrokesSent < rawBudget ? { t0: ne.timeStamp, rows: [] } : null
          logRow(log, ne, 'd')
          const f = new PenFilter(filterOptions())
          const pencil = e.pointerType === 'pen'
          pen.current = { f, r, log, pencil }
          ctl.down(pageKey, norm(f.push(sample(ne, r, pencil)) ?? [ne.clientX - r.left, ne.clientY - r.top], r))
        }}
        onPointerMove={(e) => {
          // only while the pen is down (a hovering Pencil sends moves too)
          const pn = pen.current
          if (!ctl || !pn || !draws(e)) return
          // The Pencil's in-between samples (240 a second; a slow movement can come with none listed, then it's just
          // the event), cleaned: repeats dropped, the pixel steps smoothed
          const ne = e.nativeEvent
          const co = ne.getCoalescedEvents?.() as PointerEvent[] | undefined
          const evs = co && co.length ? co : [ne]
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
          const ah = pn.f.predict(predictOptions())
          const ahead = ah.length ? ah.map((o) => norm(o, pn.r)) : undefined
          if (pts.length || ahead) ctl.move(pageKey, pts, ahead)
        }}
        onPointerUp={(e) => {
          if (!ctl) return
          const t = touch.current
          if (e.pointerType === 'touch') {
            touch.current = null
            if (t && t.id === e.pointerId && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 8 && Date.now() - t.t < 450) {
              ctl.down(pageKey, pt(e))
              ctl.up(pageKey)
            }
            return
          }
          flag(false)
          const pn = pen.current
          pen.current = null
          if (!pn) return ctl.up(pageKey)
          logRow(pn.log, e.nativeEvent, 'u')
          pn.f.push(sample(e.nativeEvent, pn.r, pn.pencil))
          // the whole stroke, smoothed both ways now it's all known
          const final = settle(pn.f.samples, filterOptions(), settleK()).map((o) => norm(o, pn.r))
          if (pn.log) sendRawLog(pn.log, { page: [Math.round(pn.r.width), Math.round(pn.r.height)], kept: pn.f.samples.length, dropped: pn.f.dropped })
          ctl.up(pageKey, final)
        }}
        onPointerCancel={() => {
          touch.current = null
          pen.current = null
          flag(false)
          ctl?.up(pageKey)
        }}
      >
        {paper && <Paper paper={paper} w={width} h={height} />}
        {hls.flatMap((h) => h.rects.map(([x, y, w, hh], i) => <rect key={`${h.id}-${i}`} x={x * width} y={y * height} width={w * width} height={hh * height} fill={h.colour} opacity={0.35} />))}
        {marks?.map((m, i) => <rect key={`m${i}`} x={m.r[0] * width - 1} y={m.r[1] * height - 1} width={m.r[2] * width + 2} height={m.r[3] * height + 2} fill={m.cur ? 'rgba(242,165,65,.45)' : 'rgba(255,230,0,.35)'} rx={2} />)}
        <AnnShapes strokes={shownStrokes} objects={shownObjects} w={width} h={height} aspect={aspect} selected={selected ?? undefined} pending={pending} rev={lookRev} />
        {liveShape}
        {sb && <rect x={sb[0] * width - 6} y={sb[1] * height - 6} width={(sb[2] - sb[0]) * width + 12} height={(sb[3] - sb[1]) * height + 12} fill="none" stroke="#2B5DA8" strokeWidth={1.5} strokeDasharray="6 5" rx={4} />}
      </svg>
      {/* what's being drawn: its own layer, painted directly (stroke space, stretched to the page) */}
      <svg ref={liveSvg} className="ink-live" width={width} height={height} viewBox={`0 0 ${INK_BASE_WIDTH} ${baseHeight(aspect)}`} preserveAspectRatio="none" />
      {selBox && !shift && (
        // The actions run when the finger or Pencil lifts off the button (not on "click": a Pencil tap on iPad, or a tap
        // right after the lasso closes, doesn't always make one)
        <div className="r-selbar" style={{ left: Math.max(0, selBox[0] * width), top: Math.max(0, selBox[1] * height - 52) }} onPointerDown={(e) => e.stopPropagation()}>
          {(
            [
              ['copy', 'Copy'],
              ['duplicate', 'Duplicate'],
              ['colour', 'Colour'],
              ...(hasNodes ? [['tidy', 'Tidy']] : []),
              ['delete', 'Delete']
            ] as ['copy' | 'duplicate' | 'colour' | 'tidy' | 'delete', string][]
          ).map(([a, label]) => (
            <button key={a} className="btn sm" style={a === 'delete' ? { color: '#FF8A8A' } : undefined} onPointerUp={(e) => { e.stopPropagation(); onSelAction(a) }}>
              {label}
            </button>
          ))}
        </div>
      )}
      <span className="r-num">{isPdf ? pageKey : '+'}</span>
    </div>
  )
})

function LassoIcon({ rect }: { rect: boolean }): ReactNode {
  return (
    <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeDasharray="3 2.5" strokeLinecap="round">
      {rect ? <rect x="4" y="5" width="16" height="13" rx="1.5" /> : <path d="M12 4c5 0 8 2.5 8 5.5S16.5 15 12 15 4 12.5 4 9.5 7 4 12 4zM8 14.5c-1 2-1 4 1 5.5" />}
    </svg>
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
        {value && <button className="btn big grow" style={{ color: '#FF8A8A' }} onClick={() => onSave('')}>Remove</button>}
        <button className="btn big pri grow" onClick={() => onSave(v.trim())}>Save</button>
      </div>
    </Sheet>
  )
}

function JumpSheet({ order, current, onClose, onGo, onInsert, onRemove }: { order: { key: number; inserted?: Inserted }[]; current: number; onClose: () => void; onGo: (k: number) => void; onInsert: (after: number, paper: Inserted['paper']) => void; onRemove: (k: number) => void }): ReactNode {
  const [i, setI] = useState(Math.max(0, order.findIndex((p) => p.key === current)))
  const p = order[i]
  return (
    <Sheet title="Pages" onClose={onClose}>
      <input type="range" min={0} max={order.length - 1} value={i} onChange={(e) => setI(Number(e.target.value))} />
      <div className="row-flex" style={{ gap: 8 }}>
        <span className="grow">Page {i + 1} of {order.length}{p?.inserted ? ` · inserted (${p.inserted.paper})` : ''}</span>
        <button className="btn pri big" onClick={() => { onGo(p.key); onClose() }}>Go</button>
      </div>
      <span className="label">Insert a page after this one</span>
      <div className="row-flex" style={{ gap: 8 }}>
        {(['blank', 'lined', 'grid'] as const).map((paper) => <button key={paper} className="btn grow" onClick={() => { onInsert(p.key, paper); onClose() }}>{{ blank: 'Blank', lined: 'Lined', grid: 'Squared' }[paper]}</button>)}
      </div>
      {p?.inserted && <button className="btn" style={{ color: '#FF8A8A' }} onClick={() => { onRemove(p.key); onClose() }}>Remove this inserted page (and what's on it)</button>}
    </Sheet>
  )
}

/** D1 · GoodNotes round trip: open the PDF there (named with its citation key), annotate, export to the folder the
 *  laptop watches; it comes back attached as this paper's annotated copy. */
export function GoodNotesSheet({ id, onClose }: { id: string; onClose: () => void }): ReactNode {
  const item = useCmp((s) => s.remote?.library.find((i) => i.id === id))
  const folder = useCmp((s) => s.remote?.goodnotes)
  return (
    <Sheet title="GoodNotes" onClose={onClose}>
      <div className="row-flex" style={{ gap: 8 }}>
        <span className="dot" style={{ background: item?.annotated ? 'var(--green)' : 'var(--faint)' }} />
        <span>{item?.annotated ? 'An annotated copy from GoodNotes is attached: switch Original | GoodNotes at the top.' : 'No GoodNotes copy attached yet.'}</span>
      </div>
      {!folder && <span style={{ fontSize: 13, color: '#FFB070', lineHeight: 1.5 }}>The laptop isn't watching a GoodNotes export folder yet. On the laptop: Settings › Storage › GoodNotes export folder. Pick a folder this iPad can save to (for example one in OneDrive).</span>}
      <ol className="c-steps">
        <li><button className="btn pri" onClick={() => open(pdfUrl(id))}><I n="share" s={16} /> Open the PDF</button> then tap <b>Share</b> › <b>GoodNotes</b> (import as a new document). Its name starts with the citation key{item?.key ? ` (${item.key})` : ''}: keep it.</li>
        <li>Annotate in GoodNotes.</li>
        <li>In GoodNotes: <b>Share › Export › PDF</b> › <b>Save to Files</b> › {folder ? <b>{folder}</b> : 'the watched folder'}.</li>
        <li>The laptop attaches it to this paper (Library shows <i>GoodNotes</i>) and it appears here.</li>
      </ol>
      <span className="muted" style={{ fontSize: 12, lineHeight: 1.5 }}>Ink drawn here in mille-X goes to the laptop directly; GoodNotes is for when you'd rather annotate there. <a href={authed(`/api/pdf/${id}`)} target="_blank" rel="noreferrer">Download link</a></span>
    </Sheet>
  )
}
