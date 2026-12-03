// D1.3 · The iPad reader: read a paper and annotate it with the Pencil. One finger scrolls; two fingers pinch and pan
// together (as in Photos or GoodNotes); the Pencil draws. Pages render as you reach them. Ink is a list of strokes
// saved to the laptop as operations (DS.2), drawn the same on both (shared/ink.ts); the laptop's highlights show
// here. Original | GoodNotes when an annotated copy is attached (D1, P5.4); "Open in GoodNotes" sends the PDF there
// under its citation key.
//
// Zoom: during a pinch the pages are only transformed (GPU, no redraw, so it keeps up with the fingers); when the
// fingers lift, the zoom is committed, the pages redraw sharp at the new size, and the scroll position is set so the
// spot under the fingers stays put. Each page renders into a fresh canvas that replaces the old one when it's ready
// (no white flash). The pages are centred with margin:auto, not flex centring, so a zoomed page can be panned all
// the way to its left edge.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
// The compatibility build: iPad Safari lacks some of what the modern build expects, and fails without a word.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { InkPoint, InkStroke } from '@shared/types'
import { strokePath, strokeStyle } from '@shared/ink'
import { authed, fetchCached, headers, pdfUrl, reportError, useCmp } from './state'
import { I, Seg, Sheet, SyncDot } from './ui'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

type Tool = 'pen' | 'highlighter' | 'eraser'
const PEN = ['#1F1F1F', '#C0392B', '#2B5DA8', '#1E8449']
const HIGHLIGHT = ['#F7D046', '#7FD18B', '#F59CC0', '#8EC5FF']
const ZOOM_MIN = 0.6
const ZOOM_MAX = 4
const GAP = 18 // between pages, at zoom 1 (scales with the zoom, so a pinch lands exactly)
const PAD = 20
interface Hl {
  id: string
  page: number
  rects: [number, number, number, number][]
  colour: string
}
type Change = { add: InkStroke[]; erase: InkStroke[] }
/** A pinch in progress: where it started, in the pages' own coordinates. */
interface Pinch {
  d0: number
  m0: [number, number]
  q: [number, number]
  z0: number
  k: number
  m: [number, number]
}

const sid = (): string => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const clampZoom = (z: number): number => Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z))

export function Reader({ id, annotated: startAnnotated = false, onSide }: { id: string; annotated?: boolean; onSide?: () => void }): ReactNode {
  const item = useCmp((s) => s.remote?.library.find((i) => i.id === id) ?? s.remote?.reading.find((r) => r.id === id))
  const hasAnnotated = !!(item && 'annotated' in item && item.annotated)
  const [annotated, setAnnotated] = useState(startAnnotated && hasAnnotated)
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [aspect, setAspect] = useState<number[]>([])
  const [err, setErr] = useState<string | null>(null)
  const [strokes, setStrokes] = useState<InkStroke[]>([])
  const [hls, setHls] = useState<Hl[]>([])
  const [tool, setTool] = useState<Tool>('pen')
  const [pen, setPen] = useState(PEN[0])
  const [marker, setMarker] = useState(HIGHLIGHT[0])
  const [finger, setFinger] = useState(() => localStorage.getItem('millex.fingerDraw') === '1')
  const [zoom, setZoom] = useState(1)
  const [fit, setFit] = useState(800)
  const [page, setPage] = useState(1)
  const [jump, setJump] = useState(false)
  const [gn, setGn] = useState(false)
  const [toolsOpen, setToolsOpen] = useState(true)
  const undo = useRef<Change[]>([])
  const redo = useRef<Change[]>([])
  const [, bump] = useState(0)
  const stage = useRef<HTMLDivElement>(null)
  const pages = useRef<HTMLDivElement>(null)
  const pinch = useRef<Pinch | null>(null)
  /** After a pinch: the spot (in the old pages' coordinates) to keep under the fingers once the new zoom renders */
  const anchor = useRef<{ q: [number, number]; k: number; m: [number, number] } | null>(null)
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom
  const queueInk = useCmp((s) => s.queueInk)
  const placeKey = `millex.page:${id}:${annotated ? 'gn' : 'pdf'}`

  // Load the PDF, its ink and the laptop's highlights (ink and highlights belong to the original).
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
        setDoc(d)
        // Real page shapes, a few at a time (papers are usually all the same size; books and slides aren't)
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
    fetch(`/api/ink/${id}`, { headers: headers() }).then((r) => r.json()).then((s: InkStroke[]) => !cancelled && setStrokes(s)).catch(() => undefined)
    void fetchCached<Hl[]>(`/api/ann/${id}`).then((h) => !cancelled && setHls(h ?? []))
    return () => {
      cancelled = true
    }
  }, [id, annotated])

  // Fit the page width to the screen, beside the tool palette (it floats on the right)
  useEffect(() => {
    if (!stage.current) return
    const ro = new ResizeObserver(([e]) => setFit(Math.max(300, Math.min(1100, e.contentRect.width - 48))))
    ro.observe(stage.current)
    return () => ro.disconnect()
  }, [])
  const width = Math.round((fit - (toolsOpen && !annotated ? 76 : 0)) * zoom)

  // Back to where you were in this paper
  useEffect(() => {
    if (!doc || !stage.current) return
    const p = Number(localStorage.getItem(placeKey) ?? 1)
    if (p > 1) setTimeout(() => stage.current?.querySelector(`[data-page="${p}"]`)?.scrollIntoView(), 50)
  }, [doc])
  const onScroll = (): void => {
    const el = stage.current
    if (!el) return
    let cur = 1
    for (const p of el.querySelectorAll<HTMLElement>('[data-page]')) if (p.offsetTop - el.scrollTop < el.clientHeight / 2) cur = Number(p.dataset.page)
    if (cur !== page) {
      setPage(cur)
      localStorage.setItem(placeKey, String(cur))
    }
  }

  // Touch: the Pencil never scrolls; two fingers pinch and pan at once; one finger scrolls natively.
  useEffect(() => {
    const el = stage.current
    if (!el) return
    const stylus = (e: TouchEvent): boolean => [...e.touches].some((t) => (t as Touch & { touchType?: string }).touchType === 'stylus')
    const mid = (e: TouchEvent): [number, number] => [(e.touches[0].clientX + e.touches[1].clientX) / 2, (e.touches[0].clientY + e.touches[1].clientY) / 2]
    const dist = (e: TouchEvent): number => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY)
    const show = (p: Pinch): void => {
      const inner = pages.current
      if (!inner) return
      inner.style.willChange = 'transform'
      inner.style.transformOrigin = `${p.q[0]}px ${p.q[1]}px`
      inner.style.transform = `translate(${p.m[0] - p.m0[0]}px, ${p.m[1] - p.m0[1]}px) scale(${p.k})`
    }
    const start = (e: TouchEvent): void => {
      if (stylus(e)) return void e.preventDefault()
      if (finger && e.touches.length === 1) return void e.preventDefault()
      if (e.touches.length !== 2 || !pages.current) return
      e.preventDefault()
      const m0 = mid(e)
      const r = pages.current.getBoundingClientRect()
      pinch.current = { d0: dist(e), m0, q: [m0[0] - r.left, m0[1] - r.top], z0: zoomRef.current, k: 1, m: m0 }
    }
    const move = (e: TouchEvent): void => {
      if (stylus(e) || (finger && e.touches.length === 1)) return void e.preventDefault()
      const p = pinch.current
      if (!p || e.touches.length !== 2) return
      e.preventDefault()
      p.k = clampZoom(p.z0 * (dist(e) / p.d0)) / p.z0
      p.m = mid(e)
      show(p)
    }
    const end = (e: TouchEvent): void => {
      const p = pinch.current
      if (!p || e.touches.length >= 2) return
      pinch.current = null
      anchor.current = { q: p.q, k: p.k, m: p.m }
      const z = clampZoom(p.z0 * p.k)
      // Only a pan: no redraw needed, just move the scroll position and drop the transform
      if (Math.abs(z - zoomRef.current) < 0.005) {
        anchor.current = { q: p.q, k: 1, m: p.m }
        settle()
      } else setZoom(z)
    }
    // Safari's own pinch gesture would zoom the whole app: it's ours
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
  }, [finger])

  /** Put the pinched spot back under the fingers at the new size, and drop the transform, in one frame. */
  const settle = (): void => {
    const a = anchor.current
    const el = stage.current
    const inner = pages.current
    if (!a || !el || !inner) return
    anchor.current = null
    inner.style.transform = ''
    inner.style.willChange = ''
    const r = inner.getBoundingClientRect()
    el.scrollLeft += r.left + a.q[0] * a.k - a.m[0]
    el.scrollTop += r.top + a.q[1] * a.k - a.m[1]
  }
  useLayoutEffect(settle, [zoom])

  const apply = useCallback(
    (c: Change, record = true): void => {
      const gone = new Set(c.erase.map((s) => s.id))
      setStrokes((cur) => [...cur.filter((s) => !gone.has(s.id)), ...c.add])
      queueInk({ item: id, add: c.add, erase: [...gone] })
      if (record) {
        undo.current.push(c)
        redo.current = []
        bump((x) => x + 1)
      }
    },
    [id, queueInk]
  )
  const undoOne = (): void => {
    const c = undo.current.pop()
    if (!c) return
    // Undoing an erase brings the stroke back under a new id (ids are never reused: other devices may have seen it)
    const back = c.erase.map((s) => ({ ...s, id: sid() }))
    apply({ add: back, erase: c.add }, false)
    redo.current.push({ add: c.add.map((s) => ({ ...s, id: sid() })), erase: back })
    bump((x) => x + 1)
  }
  const redoOne = (): void => {
    const c = redo.current.pop()
    if (!c) return
    apply(c, false)
    undo.current.push(c)
    bump((x) => x + 1)
  }

  const byPage = useMemo(() => {
    const m = new Map<number, InkStroke[]>()
    for (const s of strokes) m.set(s.page, [...(m.get(s.page) ?? []), s])
    return m
  }, [strokes])
  const hlByPage = useMemo(() => {
    const m = new Map<number, Hl[]>()
    for (const h of hls) m.set(h.page, [...(m.get(h.page) ?? []), h])
    return m
  }, [hls])

  const colour = tool === 'highlighter' ? marker : pen
  const n = doc?.numPages ?? 0
  return (
    <div className="r-root" data-spec-id="D1.3">
      <div className="r-top safe-top">
        {onSide && <button className="c-icon" onClick={onSide} aria-label="Sidebar"><I n="side" /></button>}
        <div className="c-bar-title" style={{ minWidth: 0 }}>
          <strong className="ellipsis">{item?.title ?? 'Paper'}</strong>
        </div>
        {hasAnnotated && <Seg options={['pdf', 'gn'] as const} value={annotated ? 'gn' : 'pdf'} onChange={(v) => setAnnotated(v === 'gn')} labels={{ pdf: 'Original', gn: 'GoodNotes' }} />}
        <button className="btn" onClick={() => setGn(true)}>GoodNotes</button>
        {n > 0 && <button className="btn mono" onClick={() => setJump(true)}>{page} / {n}</button>}
        <SyncDot text={false} />
      </div>
      <div className="r-body">
        <div ref={stage} className="r-stage" onScroll={onScroll} data-drawing="0">
          {err && <div className="c-empty">Can't open this PDF ({err}). It may not be on the laptop yet, or the laptop is away.</div>}
          {!doc && !err && <div className="c-empty">Loading…</div>}
          {doc && (
            <div ref={pages} className="r-pages" style={{ gap: GAP * zoom, padding: `${PAD * zoom}px ${24 * zoom}px ${60 * zoom}px` }}>
              {Array.from({ length: n }, (_, i) => (
                <Page
                  key={`${annotated}-${i}`}
                  doc={doc}
                  n={i + 1}
                  width={width}
                  zoomed={zoom > 1.2}
                  aspect={aspect[i] ?? 1.3}
                  strokes={annotated ? [] : byPage.get(i + 1) ?? []}
                  hls={annotated ? [] : hlByPage.get(i + 1) ?? []}
                  tool={tool}
                  colour={colour}
                  finger={finger}
                  drawable={!annotated}
                  onChange={apply}
                  stage={stage}
                />
              ))}
            </div>
          )}
        </div>
        {!annotated && (
          <div className={`r-tools${toolsOpen ? '' : ' folded'}`}>
            <button className="r-tool" onClick={() => setToolsOpen(!toolsOpen)} aria-label="Tools">{toolsOpen ? '›' : '‹'}</button>
            {toolsOpen && (
              <>
                {(['pen', 'highlighter', 'eraser'] as const).map((t) => (
                  <button key={t} className={`r-tool${tool === t ? ' on' : ''}`} onClick={() => setTool(t)} aria-label={t}><I n={t === 'pen' ? 'pen' : t === 'highlighter' ? 'marker' : 'eraser'} /></button>
                ))}
                <div className="r-sep" />
                {(tool === 'highlighter' ? HIGHLIGHT : PEN).map((c) => (
                  <button key={c} className={`r-sw${colour === c ? ' on' : ''}`} style={{ background: c }} onClick={() => (tool === 'highlighter' ? setMarker(c) : (setPen(c), tool === 'eraser' && setTool('pen')))} aria-label={c} />
                ))}
                <div className="r-sep" />
                <button className="r-tool" disabled={!undo.current.length} onClick={undoOne} aria-label="Undo"><I n="undo" /></button>
                <button className="r-tool" disabled={!redo.current.length} onClick={redoOne} aria-label="Redo"><I n="redo" /></button>
                <div className="r-sep" />
                <button className={`r-tool${finger ? ' on' : ''}`} title="Draw with a finger (no Pencil)" onClick={() => { setFinger(!finger); localStorage.setItem('millex.fingerDraw', finger ? '0' : '1') }} style={{ fontSize: 18 }}>☝</button>
              </>
            )}
          </div>
        )}
      </div>
      {jump && n > 0 && <JumpSheet n={n} page={page} onClose={() => setJump(false)} onGo={(p) => stage.current?.querySelector(`[data-page="${p}"]`)?.scrollIntoView()} />}
      {gn && <GoodNotesSheet id={id} onClose={() => setGn(false)} />}
    </div>
  )
}

function Page({ doc, n, width, zoomed, aspect, strokes, hls, tool, colour, finger, drawable, onChange, stage }: { doc: PDFDocumentProxy; n: number; width: number; zoomed: boolean; aspect: number; strokes: InkStroke[]; hls: Hl[]; tool: Tool; colour: string; finger: boolean; drawable: boolean; onChange: (c: Change) => void; stage: React.RefObject<HTMLDivElement | null> }): ReactNode {
  const box = useRef<HTMLDivElement>(null)
  const holder = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const [live, setLive] = useState<InkPoint[] | null>(null)
  const height = Math.round(width * aspect)

  // Render only pages near the screen (and drop far ones), so long PDFs stay light; zoomed in, only what's in view.
  useEffect(() => {
    const el = box.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { root: stage.current, rootMargin: zoomed ? '30% 30%' : '100% 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [stage, zoomed])
  useEffect(() => {
    const h = holder.current
    if (!near || !h) return
    let cancelled = false
    let task: { cancel(): void; promise: Promise<void> } | null = null
    const fresh = document.createElement('canvas')
    doc
      .getPage(n)
      .then((page) => {
        if (cancelled) return
        const base = page.getViewport({ scale: 1 })
        // Sharp on Retina, within Safari's canvas limits (16.7 M pixels each, a few hundred MB in all): zoomed in,
        // fewer pages are kept, so each may be larger.
        const css = width * width * aspect
        const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt((zoomed ? 15_000_000 : 5_000_000) / css))
        const vp = page.getViewport({ scale: (width / base.width) * dpr })
        fresh.width = Math.round(vp.width)
        fresh.height = Math.round(vp.height)
        task = page.render({ canvas: fresh, viewport: vp } as never) as unknown as { cancel(): void; promise: Promise<void> }
        return task.promise.then(() => {
          if (cancelled) return
          // Swap in the new drawing only when it's done; the old one (stretched) shows until then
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
        reportError(`reader: draw page ${n}`, e)
      })
    return () => {
      cancelled = true
      task?.cancel()
      if (!fresh.parentElement) {
        fresh.width = 0
        fresh.height = 0
      }
    }
  }, [near, doc, n, width, zoomed])
  // Off screen: free the drawing (Safari keeps a canvas's memory until it's resized to nothing)
  useEffect(() => {
    if (near) return
    const old = holder.current?.firstElementChild as HTMLCanvasElement | null
    if (old) {
      old.width = 0
      old.height = 0
      holder.current?.replaceChildren()
    }
  }, [near])

  const pt = (e: React.PointerEvent | PointerEvent): InkPoint => {
    const r = box.current!.getBoundingClientRect()
    const x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))
    const y = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))
    // The Pencil's pressure makes the line thicker and thinner, as on paper
    return e.pointerType === 'pen' && e.pressure > 0 ? [x, y, Math.round(e.pressure * 1000) / 1000] : [x, y]
  }
  const draws = (e: React.PointerEvent): boolean => drawable && (e.pointerType === 'pen' || e.pointerType === 'mouse' || (finger && e.pointerType === 'touch'))
  const eraseAt = (p: InkPoint): void => {
    const hit = strokes.find((s) => s.points.some(([x, y]) => Math.hypot(x - p[0], (y - p[1]) * aspect) < 0.015))
    if (hit) onChange({ add: [], erase: [hit] })
  }
  const flag = (on: boolean): void => void stage.current?.setAttribute('data-drawing', on ? '1' : '0')
  const liveStroke = live ? { tool: tool === 'highlighter' ? ('highlighter' as const) : ('pen' as const), colour, points: live } : null
  return (
    <div ref={box} className="r-page" data-page={n} style={{ width, height }}>
      <div ref={holder} className="r-canvas" />
      {failed && <span className="r-failed">Couldn't draw this page: {failed}</span>}
      <svg
        className="ink"
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        style={{ touchAction: finger ? 'none' : 'pan-x pan-y' }}
        onPointerDown={(e) => {
          if (!draws(e)) return
          ;(e.target as Element).setPointerCapture(e.pointerId)
          flag(true)
          if (tool === 'eraser') eraseAt(pt(e))
          else setLive([pt(e)])
        }}
        onPointerMove={(e) => {
          if (!draws(e)) return
          if (tool === 'eraser') return void (e.buttons && eraseAt(pt(e)))
          if (!live) return
          // The Pencil reports more points than frames (240 a second): use them all
          const evs = (e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent]) as PointerEvent[]
          setLive((cur) => (cur ? [...cur, ...evs.map(pt)] : cur))
        }}
        onPointerUp={() => {
          flag(false)
          if (live && live.length > 1 && tool !== 'eraser') onChange({ add: [{ id: sid(), page: n, tool, colour, points: live, created: new Date().toISOString(), device: 'ipad' }], erase: [] })
          setLive(null)
        }}
        onPointerCancel={() => {
          flag(false)
          setLive(null)
        }}
      >
        {hls.flatMap((h) => h.rects.map(([x, y, w, hh], i) => <rect key={`${h.id}-${i}`} x={x * width} y={y * height} width={w * width} height={hh * height} fill={h.colour} opacity={0.35} />))}
        {strokes.map((s) => <path key={s.id} d={strokePath(s, width, height)} {...strokeStyle(s)} style={s.tool === 'highlighter' ? { mixBlendMode: 'multiply' } : undefined} />)}
        {liveStroke && <path d={strokePath(liveStroke, width, height, true)} {...strokeStyle(liveStroke)} style={liveStroke.tool === 'highlighter' ? { mixBlendMode: 'multiply' } : undefined} />}
      </svg>
      <span className="r-num">{n}</span>
    </div>
  )
}

function JumpSheet({ n, page, onClose, onGo }: { n: number; page: number; onClose: () => void; onGo: (p: number) => void }): ReactNode {
  const [p, setP] = useState(page)
  return (
    <Sheet title="Go to page" onClose={onClose}>
      <input type="range" min={1} max={n} value={p} onChange={(e) => setP(Number(e.target.value))} />
      <div className="row-flex" style={{ gap: 8 }}>
        <input className="c-fld" type="number" min={1} max={n} value={p} onChange={(e) => setP(Math.max(1, Math.min(n, Number(e.target.value) || 1)))} style={{ width: 100 }} />
        <span className="muted grow">of {n}</span>
        <button className="btn pri big" onClick={() => { onGo(p); onClose() }}>Go</button>
      </div>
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
