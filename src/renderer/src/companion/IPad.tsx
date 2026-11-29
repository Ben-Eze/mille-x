// D1 · iPad companion: reading list from the laptop (D1.2), PDF reader with Apple Pencil ink (D1.3) saved to the
// laptop as a list of operations (draw/erase), Follow laptop (D1.5). Ink appears live in the laptop's Reader.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { InkStroke } from '@shared/types'
import { Toggle } from '@/components/ui'
import { headers, pdfUrl, sync, useCmp } from './state'
import { Unpaired } from './Phone'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

type Tool = 'pen' | 'highlighter' | 'eraser'
const COLOURS = ['#C0392B', '#2B5DA8', '#1E8449', '#111111']

export function IPad(): ReactNode {
  const { remote, follow, set, online, paired, toast } = useCmp()
  const [doc, setDoc] = useState<string | null>(null)
  const [tool, setTool] = useState<Tool>('pen')
  const [colour, setColour] = useState(COLOURS[0])
  const root = useRef<HTMLDivElement>(null)
  const [narrow, setNarrow] = useState(false)
  const [sideOpen, setSideOpen] = useState(false)
  useEffect(() => {
    if (!root.current) return
    const ro = new ResizeObserver(([e]) => setNarrow(e.contentRect.width < 1000))
    ro.observe(root.current)
    return () => ro.disconnect()
  }, [])
  const active = follow && remote?.current && remote.reading.some((r) => r.id === remote.current) ? remote.current : doc ?? remote?.reading[0]?.id ?? null
  const item = remote?.reading.find((r) => r.id === active)
  const queued = useCmp((s) => s.inkQueue.length)
  const showSide = !narrow || sideOpen

  if (!paired) return <div className="cmp"><Unpaired /></div>

  return (
    <div ref={root} className="cmp" data-spec-id="D1" style={{ position: 'relative' }}>
      <div className="ip-top safe-top" style={{ height: 'auto', minHeight: 54, paddingBottom: 8 }}>
        {narrow && <button className="btn icon" onClick={() => setSideOpen(!sideOpen)}>☰</button>}
        <strong>mille-X</strong>
        <span className="muted row-flex" style={{ gap: 6, cursor: 'pointer' }} data-spec-id="D1.1" onClick={() => void sync()}>
          <span className="dot" style={{ background: online ? 'var(--green)' : 'var(--faint)' }} />
          {online ? `Connected · ${remote?.project ?? ''}` : 'Laptop away · working offline'}
        </span>
        <span className="grow" />
        <span style={{ color: queued ? 'var(--accent)' : 'var(--green)', fontSize: 13 }}>{queued ? `${queued} ink changes queued` : online ? 'Saved to laptop' : ''}</span>
        <span className="row-flex" data-spec-id="D1.5" style={{ gap: 8 }}>
          <Toggle on={follow} onChange={(v) => set({ follow: v })} />
          Follow laptop
        </span>
      </div>
      <div style={{ flex: 1, display: 'flex', minHeight: 0, position: 'relative' }}>
        {showSide && (
          <div className="ip-side" data-spec-id="D1.2" style={narrow ? { position: 'absolute', zIndex: 5, top: 0, bottom: 0, left: 0, background: 'var(--bg-pane)', boxShadow: '10px 0 30px rgba(0,0,0,.4)' } : undefined} onClick={() => narrow && setSideOpen(false)}>
            <span className="label">Reading list</span>
            {(remote?.reading ?? []).length === 0 && <span className="muted" style={{ fontSize: 12, padding: 6 }}>Send papers from the laptop (Ctrl+I), or open one there with Follow laptop on.</span>}
            {(remote?.reading ?? []).map((r) => (
              <div key={r.id} className={`list-row${r.id === active ? ' sel' : ''}`} style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 3 }} onClick={() => { setDoc(r.id); set({ follow: false }) }}>
                {r.title}
                <span className="muted" style={{ fontSize: 11 }}>{r.short}{r.id === remote?.current ? ' · open on laptop' : r.sent ? ' · sent' : ''}</span>
              </div>
            ))}
          </div>
        )}
        <div className="ip-stage" data-spec-id="D1.3" style={{ flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-start', gap: 16 }}>
          {item ? <PdfInk key={item.id} id={item.id} tool={tool} colour={colour} /> : <span className="muted" style={{ marginTop: 80 }}>Nothing to read yet.</span>}
          <div className="ip-tools">
            {([['pen', '✎'], ['highlighter', '▬'], ['eraser', '⌫']] as const).map(([t, g]) => (
              <button key={t} className={`tool${tool === t ? ' on' : ''}`} title={t} onClick={() => setTool(t)}>{g}</button>
            ))}
            {COLOURS.map((c) => <span key={c} className={`sw${colour === c ? ' on' : ''}`} style={{ background: c }} onClick={() => setColour(c)} />)}
          </div>
        </div>
      </div>
      {toast && <div className="m-toast fadein">{toast}</div>}
    </div>
  )
}

function PdfInk({ id, tool, colour }: { id: string; tool: Tool; colour: string }): ReactNode {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [strokes, setStrokes] = useState<InkStroke[]>([])
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    pdfjs.getDocument({ url: pdfUrl(id) }).promise.then(setDoc).catch((e) => setErr((e as Error).message))
    fetch(`/api/ink/${id}`, { headers: headers() }).then((r) => r.json()).then((s: InkStroke[]) => setStrokes(s)).catch(() => undefined)
  }, [id])
  if (err) return <span className="muted" style={{ marginTop: 60 }}>Can't load this PDF offline yet ({err}).</span>
  if (!doc) return <span className="muted" style={{ marginTop: 60 }}>Loading…</span>
  return (
    <>
      {Array.from({ length: Math.min(doc.numPages, 60) }, (_, i) => (
        <InkPage key={i} doc={doc} n={i + 1} item={id} tool={tool} colour={colour} strokes={strokes.filter((s) => s.page === i + 1)} onChange={(add, erase) => {
          setStrokes((cur) => [...cur.filter((s) => !erase.includes(s.id)), ...add])
          useCmp.getState().queueInk({ item: id, add, erase })
        }} />
      ))}
    </>
  )
}

function InkPage({ doc, n, item, tool, colour, strokes, onChange }: { doc: PDFDocumentProxy; n: number; item: string; tool: Tool; colour: string; strokes: InkStroke[]; onChange: (add: InkStroke[], erase: string[]) => void }): ReactNode {
  const canvas = useRef<HTMLCanvasElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  const [live, setLive] = useState<[number, number][] | null>(null)
  useEffect(() => {
    let cancelled = false
    doc.getPage(n).then(async (page) => {
      const width = Math.min(760, (box.current?.parentElement?.clientWidth ?? 800) - 110)
      const base = page.getViewport({ scale: 1 })
      const vp = page.getViewport({ scale: width / base.width })
      if (cancelled || !canvas.current) return
      const dpr = window.devicePixelRatio || 1
      canvas.current.width = vp.width * dpr
      canvas.current.height = vp.height * dpr
      setSize({ w: vp.width, h: vp.height })
      await page.render({ canvas: canvas.current, viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined } as never).promise
    })
    return () => {
      cancelled = true
    }
  }, [doc, n])
  const pt = (e: React.PointerEvent): [number, number] => {
    const r = box.current!.getBoundingClientRect()
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]
  }
  const eraseAt = (p: [number, number]): void => {
    const hit = strokes.find((s) => s.points.some(([x, y]) => Math.hypot(x - p[0], (y - p[1]) * 1.3) < 0.015))
    if (hit) onChange([], [hit.id])
  }
  const path = (pts: [number, number][]): string => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${(x * (size?.w ?? 1)).toFixed(1)} ${(y * (size?.h ?? 1)).toFixed(1)}`).join(' ')
  return (
    <div ref={box} style={{ position: 'relative', width: size?.w, height: size?.h, background: '#fff', boxShadow: '0 6px 24px rgba(0,0,0,.35)', flexShrink: 0 }}>
      <canvas ref={canvas} style={{ width: size?.w, height: size?.h, display: 'block' }} />
      <svg
        className="ink"
        width={size?.w}
        height={size?.h}
        // Pencil draws; one finger scrolls (palm-friendly). Mouse draws too, for testing on a laptop.
        style={{ touchAction: 'pan-y' }}
        onPointerDown={(e) => {
          if (e.pointerType === 'touch') return
          ;(e.target as Element).setPointerCapture(e.pointerId)
          if (tool === 'eraser') eraseAt(pt(e))
          else setLive([pt(e)])
        }}
        onPointerMove={(e) => {
          if (e.pointerType === 'touch') return
          if (tool === 'eraser' && e.buttons) eraseAt(pt(e))
          else if (live) setLive([...live, pt(e)])
        }}
        onPointerUp={() => {
          if (live && live.length > 1 && tool !== 'eraser') onChange([{ id: `${Date.now()}${Math.random().toString(36).slice(2, 6)}`, page: n, tool, colour, points: live, created: new Date().toISOString(), device: 'ipad' }], [])
          setLive(null)
        }}
      >
        {strokes.map((s) => <path key={s.id} d={path(s.points)} fill="none" stroke={s.colour} strokeWidth={s.tool === 'highlighter' ? 14 : 2.4} strokeOpacity={s.tool === 'highlighter' ? 0.35 : 1} strokeLinecap="round" strokeLinejoin="round" />)}
        {live && <path d={path(live)} fill="none" stroke={colour} strokeWidth={tool === 'highlighter' ? 14 : 2.4} strokeOpacity={tool === 'highlighter' ? 0.35 : 1} strokeLinecap="round" strokeLinejoin="round" />}
      </svg>
      <span style={{ position: 'absolute', right: -28, top: 0, font: '11px var(--mono)', color: '#888' }}>{n}</span>
      <span hidden>{item}</span>
    </div>
  )
}
