// D1 · iPad companion: pairing status (D1.1), reading list (D1.2), reader + Pencil ink (D1.3), ink notebooks (D1.4),
// Follow laptop (D1.5). Ink is real (pointer events, works with Apple Pencil); syncing it to the laptop is Phase 9.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AARD_QUOTE, SRC } from '@/mock/world'
import { Lines, Toggle } from '@/components/ui'
import { SENT, useCmp, type Stroke } from './state'

type Tool = 'pen' | 'highlighter' | 'eraser' | 'lasso'
const COLOURS = ['#C0392B', '#2B5DA8', '#1E8449', '#111111']
const PAGE_W = 640
const PAGE_H = 880

export function IPad(): ReactNode {
  const { follow, doc, strokes, savedAt, online, set, toast } = useCmp()
  const [page, setPage] = useState<string>('doc')
  const [tool, setTool] = useState<Tool>('pen')
  const [colour, setColour] = useState(COLOURS[0])
  const [notebooks, setNotebooks] = useState(['Page 1 · Aardvark'])
  const root = useRef<HTMLDivElement>(null)
  const [narrow, setNarrow] = useState(false)
  const [sideOpen, setSideOpen] = useState(false)
  useEffect(() => {
    if (!root.current) return
    const ro = new ResizeObserver(([e]) => setNarrow(e.contentRect.width < 1000))
    ro.observe(root.current)
    return () => ro.disconnect()
  }, [])
  const showSide = !narrow || sideOpen
  const src = SRC[doc]
  const saved = savedAt ? `Saved to laptop · ${Math.round((Date.now() - savedAt) / 1000) < 5 ? 'just now' : 'a moment ago'}` : online ? 'Synced' : 'Offline · changes queued'

  return (
    <div ref={root} className="cmp" data-spec-id="D1" style={{ position: 'relative' }}>
      <div className="ip-top safe-top" style={{ height: 'auto', minHeight: 54, paddingBottom: 8 }}>
        {narrow && <button className="btn icon" onClick={() => setSideOpen(!sideOpen)}>☰</button>}
        <strong>mille-X</strong>
        <span className="muted row-flex" style={{ gap: 6, cursor: 'pointer' }} data-spec-id="D1.1" onClick={() => useCmp.getState().setOnline(!online)} title="Tap to simulate the laptop coming in/out of reach">
          <span className="dot" style={{ background: online ? 'var(--green)' : 'var(--faint)' }} />
          {online ? 'Paired with laptop' : 'Laptop away · working offline'}
        </span>
        <span className="grow" />
        <span style={{ color: savedAt ? 'var(--green)' : 'var(--muted)', fontSize: 13 }}>{saved}</span>
        <span className="row-flex" data-spec-id="D1.5" style={{ gap: 8 }}>
          <Toggle on={follow} onChange={(v) => set({ follow: v })} />
          Follow laptop
        </span>
      </div>
      <div style={{ flex: 1, display: 'flex', minHeight: 0, position: 'relative' }}>
        {showSide && <div className="ip-side" data-spec-id="D1.2" style={narrow ? { position: 'absolute', zIndex: 5, top: 0, bottom: 0, left: 0, background: 'var(--bg-pane)', boxShadow: '10px 0 30px rgba(0,0,0,.4)' } : undefined} onClick={() => narrow && setSideOpen(false)}>
          <span className="label">On laptop now</span>
          <div className={`list-row${page === 'doc' && doc === 'aardvark' ? ' sel' : ''}`} style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 3 }} onClick={() => { set({ doc: 'aardvark' }); setPage('doc') }}>
            {SRC.aardvark.t}
            <span className="muted" style={{ fontSize: 11 }}>p.1 · {follow ? 'following' : 'not following'}</span>
          </div>
          <span className="label" style={{ marginTop: 12 }}>Sent to iPad</span>
          {SENT.map((s) => (
            <div key={s.id} className={`list-row${page === 'doc' && doc === s.id ? ' sel' : ''}`} onClick={() => { set({ doc: s.id, follow: false }); setPage('doc') }}>
              {s.short}
            </div>
          ))}
          <span className="label" style={{ marginTop: 12 }} data-spec-id="D1.4">Ink notebooks</span>
          {notebooks.map((n) => (
            <div key={n} className={`list-row${page === n ? ' sel' : ''}`} onClick={() => setPage(n)}>✎ {n}</div>
          ))}
          <div className="list-row muted" onClick={() => { const n = `Page ${notebooks.length + 1} · blank`; setNotebooks([...notebooks, n]); setPage(n) }}>+ New page</div>
        </div>}
        <div className="ip-stage" data-spec-id="D1.3">
          <div className="paper" style={{ width: `min(${PAGE_W}px, calc(100% - 96px))`, aspectRatio: `${PAGE_W} / ${PAGE_H}`, padding: '40px 46px', overflow: 'hidden', display: 'flex', flexDirection: 'column', gap: 12, position: 'relative', flexShrink: 0, ...(page !== 'doc' ? { backgroundImage: 'linear-gradient(#e7e2d6 1px, transparent 1px)', backgroundSize: '100% 30px' } : {}) }}>
            {page === 'doc' ? (
              <>
                <div style={{ font: '600 19px/1.3 var(--serif)' }}>{src.t}</div>
                <div style={{ font: '13px var(--serif)', color: '#55524B' }}>{src.authors}</div>
                <Lines n={5} paper />
                {doc === 'aardvark' ? <div className="hl" style={{ font: '14px/1.5 var(--serif)', padding: '2px 4px' }}>{AARD_QUOTE}</div> : <div className="hl" style={{ height: 24 }} />}
                <Lines n={4} paper />
                <div style={{ height: 170, background: '#E6E1D6', flexShrink: 0 }} />
                <Lines n={9} paper />
              </>
            ) : (
              <span className="muted" style={{ font: '12px var(--font)', color: '#8A857B' }}>{page} · attached to Allen 2025</span>
            )}
            <InkLayer page={page === 'doc' ? doc : page} tool={tool} colour={colour} strokes={strokes} />
          </div>
          <div className="ip-tools">
            {([['pen', '✎'], ['highlighter', '▬'], ['eraser', '⌫'], ['lasso', '◌']] as const).map(([t, g]) => (
              <button key={t} className={`tool${tool === t ? ' on' : ''}`} title={t === 'lasso' ? 'Lasso → clip to shelf' : t} onClick={() => setTool(t)}>{g}</button>
            ))}
            <button className="tool" title="Undo" onClick={() => useCmp.getState().undo()}>↶</button>
            {COLOURS.map((c) => (
              <span key={c} className={`sw${colour === c ? ' on' : ''}`} style={{ background: c }} onClick={() => setColour(c)} />
            ))}
          </div>
        </div>
      </div>
      {toast && <div className="m-toast fadein">{toast}</div>}
    </div>
  )
}

function InkLayer({ page, tool, colour, strokes }: { page: string; tool: Tool; colour: string; strokes: Stroke[] }): ReactNode {
  const ref = useRef<SVGSVGElement>(null)
  const [live, setLive] = useState<[number, number][] | null>(null)
  const pt = (e: React.PointerEvent): [number, number] => {
    const r = ref.current!.getBoundingClientRect()
    return [((e.clientX - r.left) / r.width) * PAGE_W, ((e.clientY - r.top) / r.height) * PAGE_H]
  }
  const eraseAt = (p: [number, number]): void => {
    const hit = strokes.find((s) => s.page === page && s.points.some(([x, y]) => Math.hypot(x - p[0], y - p[1]) < 14))
    if (hit) useCmp.getState().erase(hit.id)
  }
  const path = (pts: [number, number][]): string => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ')
  return (
    <svg
      ref={ref}
      className="ink"
      viewBox={`0 0 ${PAGE_W} ${PAGE_H}`}
      preserveAspectRatio="none"
      onPointerDown={(e) => {
        ;(e.target as Element).setPointerCapture(e.pointerId)
        const p = pt(e)
        if (tool === 'eraser') eraseAt(p)
        else setLive([p])
      }}
      onPointerMove={(e) => {
        if (e.buttons === 0 && e.pointerType === 'mouse') return
        const p = pt(e)
        if (tool === 'eraser') {
          if (e.buttons || e.pointerType !== 'mouse') eraseAt(p)
        } else if (live) setLive([...live, p])
      }}
      onPointerUp={() => {
        if (live && live.length > 1) {
          if (tool === 'lasso') useCmp.getState().say('Lasso → clipped to the shelf (synced to the laptop)')
          else useCmp.getState().addStroke({ tool: tool as 'pen' | 'highlighter', colour, points: live, page })
        }
        setLive(null)
      }}
    >
      {strokes.filter((s) => s.page === page).map((s) => (
        <path key={s.id} d={path(s.points)} fill="none" stroke={s.colour} strokeWidth={s.tool === 'highlighter' ? 16 : 2.6} strokeOpacity={s.tool === 'highlighter' ? 0.35 : 1} strokeLinecap="round" strokeLinejoin="round" />
      ))}
      {live && (
        <path d={path(live)} fill="none" stroke={tool === 'lasso' ? '#555' : colour} strokeDasharray={tool === 'lasso' ? '6 5' : undefined} strokeWidth={tool === 'highlighter' ? 16 : 2.6} strokeOpacity={tool === 'highlighter' ? 0.35 : 1} strokeLinecap="round" strokeLinejoin="round" />
      )}
    </svg>
  )
}
