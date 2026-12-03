// D1.3 · The iPad reader: read a paper and annotate it with the Pencil. A finger scrolls (and pinches to zoom); the
// Pencil draws; pages render as you reach them. Ink is a list of strokes saved to the laptop as operations (DS.2)
// and shows live in its Reader; the laptop's highlights show here. Original | GoodNotes when an annotated copy is
// attached (D1, P5.4); "Open in GoodNotes" sends the PDF there under its citation key.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
// The compatibility build: iPad Safari lacks some of what the modern build expects, and fails without a word.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { InkStroke } from '@shared/types'
import { authed, fetchCached, headers, pdfUrl, reportError, useCmp } from './state'
import { I, Seg, Sheet, SyncDot } from './ui'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

type Tool = 'pen' | 'highlighter' | 'eraser'
const PEN = ['#1F1F1F', '#C0392B', '#2B5DA8', '#1E8449']
const HIGHLIGHT = ['#F7D046', '#7FD18B', '#F59CC0', '#8EC5FF']
const BASE_W = 800 // stroke widths are for an 800 px wide page and scale with it
interface Hl {
  id: string
  page: number
  rects: [number, number, number, number][]
  colour: string
}
type Change = { add: InkStroke[]; erase: InkStroke[] }

const sid = (): string => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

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

  // Fit the page width to the screen
  useEffect(() => {
    if (!stage.current) return
    const ro = new ResizeObserver(([e]) => setFit(Math.max(300, Math.min(1100, e.contentRect.width - 48))))
    ro.observe(stage.current)
    return () => ro.disconnect()
  }, [])
  // Pages fit beside the tool palette (it floats on the right), and pinch or the buttons zoom from there.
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

  // The Pencil never scrolls (a finger does); pinch zooms the pages, not the app.
  useEffect(() => {
    const el = stage.current
    if (!el) return
    const stylus = (e: TouchEvent): void => {
      if ([...e.touches].some((t) => (t as Touch & { touchType?: string }).touchType === 'stylus') || (finger && e.touches.length === 1)) e.preventDefault()
    }
    let z0 = 1
    const gs = (e: Event): void => {
      e.preventDefault()
      z0 = zoomRef.current
    }
    const gc = (e: Event): void => {
      e.preventDefault()
      setZoom(Math.max(0.6, Math.min(3, z0 * (e as Event & { scale: number }).scale)))
    }
    el.addEventListener('touchstart', stylus, { passive: false })
    el.addEventListener('touchmove', stylus, { passive: false })
    el.addEventListener('gesturestart', gs)
    el.addEventListener('gesturechange', gc)
    return () => {
      el.removeEventListener('touchstart', stylus)
      el.removeEventListener('touchmove', stylus)
      el.removeEventListener('gesturestart', gs)
      el.removeEventListener('gesturechange', gc)
    }
  }, [finger])
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom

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
          {doc &&
            Array.from({ length: n }, (_, i) => (
              <Page
                key={`${annotated}-${i}`}
                doc={doc}
                n={i + 1}
                width={width}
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
                <button className="r-tool" onClick={() => setZoom((z) => Math.min(3, z * 1.2))} aria-label="Zoom in"><I n="zoomin" /></button>
                <button className="r-tool" onClick={() => setZoom((z) => (Math.abs(z - 1) < 0.01 ? 1.5 : 1))} aria-label="Fit width" style={{ fontSize: 11 }}>{Math.round(zoom * 100)}%</button>
                <button className="r-tool" onClick={() => setZoom((z) => Math.max(0.6, z / 1.2))} aria-label="Zoom out"><I n="zoomout" /></button>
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

function Page({ doc, n, width, aspect, strokes, hls, tool, colour, finger, drawable, onChange, stage }: { doc: PDFDocumentProxy; n: number; width: number; aspect: number; strokes: InkStroke[]; hls: Hl[]; tool: Tool; colour: string; finger: boolean; drawable: boolean; onChange: (c: Change) => void; stage: React.RefObject<HTMLDivElement | null> }): ReactNode {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [near, setNear] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const [live, setLive] = useState<[number, number][] | null>(null)
  const height = Math.round(width * aspect)

  // Render only pages near the screen (and drop far ones), so long PDFs stay light.
  useEffect(() => {
    const el = box.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { root: stage.current, rootMargin: '100% 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [stage])
  useEffect(() => {
    if (!near || !canvas.current) return
    let cancelled = false
    let task: { cancel(): void; promise: Promise<void> } | null = null
    const c = canvas.current
    doc
      .getPage(n)
      .then((page) => {
        if (cancelled) return
        const base = page.getViewport({ scale: 1 })
        // Sharp on Retina, but within Safari's canvas limits (≈16 M pixels each, a few hundred MB in all)
        const css = width * width * aspect
        const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(5_000_000 / css))
        const vp = page.getViewport({ scale: (width / base.width) * dpr })
        c.width = Math.round(vp.width)
        c.height = Math.round(vp.height)
        task = page.render({ canvas: c, viewport: vp } as never) as unknown as { cancel(): void; promise: Promise<void> }
        return task.promise.then(() => setFailed(null))
      })
      .catch((e: Error) => {
        if (cancelled || e?.name === 'RenderingCancelledException') return
        setFailed(e?.message ?? String(e))
        reportError(`reader: draw page ${n}`, e)
      })
    return () => {
      cancelled = true
      task?.cancel()
      // Safari keeps a canvas's memory until it's resized to nothing
      c.width = 0
      c.height = 0
    }
  }, [near, doc, n, width])

  const pt = (e: React.PointerEvent | PointerEvent): [number, number] => {
    const r = box.current!.getBoundingClientRect()
    return [Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))]
  }
  const draws = (e: React.PointerEvent): boolean => drawable && (e.pointerType === 'pen' || e.pointerType === 'mouse' || (finger && e.pointerType === 'touch'))
  const eraseAt = (p: [number, number]): void => {
    const hit = strokes.find((s) => s.points.some(([x, y]) => Math.hypot(x - p[0], (y - p[1]) * aspect) < 0.015))
    if (hit) onChange({ add: [], erase: [hit] })
  }
  const flag = (on: boolean): void => void stage.current?.setAttribute('data-drawing', on ? '1' : '0')
  const k = width / BASE_W
  return (
    <div ref={box} className="r-page" data-page={n} style={{ width, height }}>
      {near && <canvas ref={canvas} style={{ width, height, display: 'block' }} />}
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
          // The Pencil reports more points than frames: use them all for a smooth line.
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
        {strokes.map((s) => <Stroke key={s.id} s={s} w={width} h={height} k={k} />)}
        {live && <Stroke s={{ id: 'live', page: n, tool: tool === 'highlighter' ? 'highlighter' : 'pen', colour, points: live, created: '', device: 'ipad' }} w={width} h={height} k={k} />}
      </svg>
      <span className="r-num">{n}</span>
    </div>
  )
}

/** A stroke as a smooth path (quadratic curves through the midpoints). */
function Stroke({ s, w, h, k }: { s: InkStroke; w: number; h: number; k: number }): ReactNode {
  const p = s.points.map(([x, y]) => [x * w, y * h])
  let d = `M${p[0][0].toFixed(1)} ${p[0][1].toFixed(1)}`
  for (let i = 1; i < p.length - 1; i++) d += ` Q${p[i][0].toFixed(1)} ${p[i][1].toFixed(1)} ${((p[i][0] + p[i + 1][0]) / 2).toFixed(1)} ${((p[i][1] + p[i + 1][1]) / 2).toFixed(1)}`
  if (p.length > 1) d += ` L${p[p.length - 1][0].toFixed(1)} ${p[p.length - 1][1].toFixed(1)}`
  const hl = s.tool === 'highlighter'
  return <path d={d} fill="none" stroke={s.colour} strokeWidth={(hl ? 16 : 2.4) * k} strokeOpacity={hl ? 0.38 : 1} strokeLinecap={hl ? 'butt' : 'round'} strokeLinejoin="round" style={hl ? { mixBlendMode: 'multiply' } : undefined} />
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
