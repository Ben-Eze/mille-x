// P10.6.5 · Timeline: the talk drawn to time (script words at 150 wpm, or dur), beats grouped into scenes by their whole
// number, thumbnails, transition marks, element lifetimes as bars you drag (a dope sheet), a ruler you can scrub.
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { TRANSITIONS, beatOf, cutNames, cutOrder, fmtTime, planned, type StageModel } from './model'

interface Props {
  m: StageModel
  cut: string
  thumbs: Record<string, string>
  /** seconds each beat took in the last rehearsal (P10.6.8) */
  actual?: Record<string, number>
  onCut: (c: string) => void
  onNewCut: () => void
  onGo: (n: string) => void
  onMove: (n: string, beforeIndex: number) => void
  onLife: (id: string, which: 'in' | 'out', n: string | null) => void
  onScrub: (pos: number | null) => void
  onSelectEl: (id: string) => void
  onBeatMenu: (n: string, x: number, y: number) => void
  onAddBuild: () => void
}

const MINW = 70

export function Timeline({ m, cut, thumbs, actual, onCut, onNewCut, onGo, onMove, onLife, onScrub, onSelectEl, onBeatMenu, onAddBuild }: Props): ReactNode {
  const [pps, setPps] = useState(9) // px per second
  const order = useMemo(() => cutOrder(m.path, cut), [m.path, cut])
  const beats = order.map((n) => beatOf(m.path, n)!).filter(Boolean)
  const widths = beats.map((b) => Math.max(MINW, planned(b) * pps))
  const xs: number[] = []
  widths.reduce((a, w, i) => ((xs[i] = a), a + w), 0)
  const total = beats.reduce((a, b) => a + planned(b), 0)
  const fullW = xs.length ? xs[xs.length - 1] + widths[widths.length - 1] : 0
  const target = typeof m.path.target === 'number' ? m.path.target : null
  const curI = order.findIndex((n) => m.beat != null && +n === +m.beat)
  const scroll = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<{ n: string; x0: number; dx: number } | null>(null)
  const [life, setLife] = useState<{ id: string; which: 'in' | 'out'; x: number } | null>(null)
  const [scrub, setScrub] = useState<number | null>(null)

  // x position (content px) → beat index boundary
  const xToIndex = (x: number): number => {
    for (let i = 0; i < xs.length; i++) if (x < xs[i] + widths[i] / 2) return i
    return xs.length
  }
  const xToPos = (x: number): number => {
    for (let i = 0; i < xs.length; i++) if (x < xs[i] + widths[i]) return i + Math.max(0, (x - xs[i]) / widths[i])
    return Math.max(0, xs.length - 1)
  }
  const contentX = (clientX: number): number => {
    const r = scroll.current!.getBoundingClientRect()
    return clientX - r.left + scroll.current!.scrollLeft
  }
  /** content x where beat number n starts (the first beat in the cut at or after n) */
  const xOf = (n: string | null, end: boolean): number => {
    if (n == null) return end ? fullW : 0
    const i = order.findIndex((k) => +k >= +n)
    return i < 0 ? fullW : xs[i]
  }

  // scenes: runs of beats with the same whole number
  const scenes: { from: number; to: number; k: number }[] = []
  beats.forEach((b, i) => {
    const k = Math.floor(+b.n)
    const last = scenes[scenes.length - 1]
    if (last && last.k === k && last.to === i - 1) last.to = i
    else scenes.push({ from: i, to: i, k })
  })
  const label = (n: string): string => {
    const b = beatOf(m.path, n)
    if (!b) return ''
    if (b.label) return b.label
    if (b.say) return b.say.slice(0, 60)
    return ''
  }
  const lanes = m.els
    .filter((e) => e.in != null || e.out != null)
    .filter((e) => xOf(e.in, false) < xOf(e.out, true))
    .sort((a, b) => +(a.in ?? 0) - +(b.in ?? 0))

  const ticks: ReactNode[] = []
  const step = pps > 12 ? 15 : pps > 5 ? 30 : 60
  for (let t = 0, x = 0, i = 0; i < beats.length; i++) {
    // ticks inside beat i
    const s = planned(beats[i])
    while (t + 1e-6 < x + s) {
      const px = xs[i] + ((t - x) / s) * widths[i]
      ticks.push(<span key={t} className="stl-tick" style={{ left: px }}>{t % 60 === 0 ? fmtTime(t) : ''}</span>)
      t += step
    }
    x += s
  }

  return (
    <div className="stl" data-spec-id="P10.6.5">
      <div className="stl-head">
        {cutNames(m.path).map((c) => (
          <button key={c} className={`stl-cut${c === cut ? ' on' : ''}`} onClick={() => onCut(c)} title={c === 'Full' ? 'Every beat' : `Cut: ${cutOrder(m.path, c).length} beats`}>
            {c} <span>{fmtTime(cutOrder(m.path, c).reduce((a, n) => a + planned(beatOf(m.path, n)!), 0))}</span>
          </button>
        ))}
        <button className="stl-cut add" onClick={onNewCut} title="New cut from this one: then drop beats from it (right-click a beat)">+ cut</button>
        <span className="grow" />
        {actual && Object.keys(actual).length > 0 && (
          <span className="stl-total" title="Last rehearsal (presenter view → Save rehearsal)" style={{ color: '#5FD39A' }}>
            rehearsed {fmtTime(order.reduce((a, n) => a + (actual[n] ?? 0), 0))} ·
          </span>
        )}
        <span className="stl-total" title="Planned length: script at 150 words a minute, or each beat's dur">
          {fmtTime(total)}
          {target ? <> / {fmtTime(target)}</> : null}
        </span>
        {target ? (
          <span className="stl-budget" title={`${Math.round((total / target) * 100)}% of the target length`}>
            <i style={{ width: `${Math.min(100, (total / target) * 100)}%`, background: total > target * 1.05 ? '#FF7A59' : 'var(--accent)' }} />
          </span>
        ) : null}
        <button className="btn sm ghost" onClick={() => setPps((p) => Math.max(2, p / 1.4))} title="Zoom out (time)">−</button>
        <button className="btn sm ghost" onClick={() => setPps((p) => Math.min(60, p * 1.4))} title="Zoom in (time)">+</button>
        <button className="btn sm" onClick={onAddBuild} title="Add a beat after this one (Ctrl+Enter)">+ beat</button>
      </div>
      <div
        className="stl-scroll"
        ref={scroll}
        onWheel={(e) => {
          if (e.ctrlKey) {
            e.preventDefault()
            setPps((p) => Math.max(2, Math.min(60, p * Math.exp(-e.deltaY * 0.002))))
          } else if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && scroll.current) scroll.current.scrollLeft += e.deltaY
        }}
      >
        <div style={{ width: fullW + 160, position: 'relative' }}>
          <div
            className="stl-ruler"
            title="Drag to scrub through the talk"
            onPointerDown={(e) => {
              ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
              const p = xToPos(contentX(e.clientX))
              setScrub(p)
              onScrub(p)
            }}
            onPointerMove={(e) => {
              if (scrub == null) return
              const p = xToPos(contentX(e.clientX))
              setScrub(p)
              onScrub(p)
            }}
            onPointerUp={() => {
              if (scrub == null) return
              const i = Math.min(order.length - 1, Math.round(scrub))
              setScrub(null)
              onScrub(null)
              if (order[i]) onGo(order[i])
            }}
          >
            {ticks}
          </div>
          <div className="stl-scenes">
            {scenes.map((s) => (
              <div key={s.from} className="stl-scene" style={{ left: xs[s.from], width: xs[s.to] + widths[s.to] - xs[s.from] - 3 }}>
                <b>{s.k}</b> {label(order[s.from])}
              </div>
            ))}
          </div>
          <div className="stl-beats">
            {beats.map((b, i) => {
              const tr = TRANSITIONS.find((t) => t.id === (b.t ?? (b.view != null ? 'fly' : 'glide')))
              const dx = drag?.n === b.n ? drag.dx : 0
              return (
                <div
                  key={b.n}
                  className={`stl-beat${i === curI ? ' on' : ''}${b.view == null ? ' build' : ''}${drag?.n === b.n ? ' drag' : ''}`}
                  style={{ left: xs[i], width: widths[i] - 3, transform: dx ? `translateX(${dx}px)` : undefined, backgroundImage: thumbs[b.n] ? `url(${thumbs[b.n]})` : undefined }}
                  title={`${b.n}${b.label ? ' · ' + b.label : ''}\n${b.say ?? '(no script)'}\n${Math.round(planned(b))} s`}
                  onPointerDown={(e) => {
                    if (e.button !== 0) return
                    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
                    setDrag({ n: b.n, x0: e.clientX, dx: 0 })
                  }}
                  onPointerMove={(e) => drag?.n === b.n && setDrag({ ...drag, dx: e.clientX - drag.x0 })}
                  onPointerUp={(e) => {
                    if (drag?.n !== b.n) return
                    const moved = Math.abs(drag.dx) > 6
                    setDrag(null)
                    if (!moved) return onGo(b.n)
                    const to = xToIndex(contentX(e.clientX))
                    if (to !== i && to !== i + 1) onMove(b.n, to)
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    onBeatMenu(b.n, e.clientX, e.clientY)
                  }}
                >
                  <span className="stl-tr" title={tr?.title}>{tr?.glyph}</span>
                  <span className="stl-n">{b.n}</span>
                  <span className="stl-l">{b.label || (b.say ? b.say.slice(0, 40) : '')}</span>
                  <span className="stl-s">{actual?.[b.n] != null ? `${Math.round(planned(b))}→${Math.round(actual[b.n])}s` : `${Math.round(planned(b))}s`}</span>
                  {actual?.[b.n] != null && (
                    <i className="stl-act" title={`Rehearsal: ${Math.round(actual[b.n])} s (planned ${Math.round(planned(b))} s)`} style={{ width: `${Math.min(100, (actual[b.n] / planned(b)) * 100)}%`, background: actual[b.n] > planned(b) * 1.25 ? '#FF7A59' : actual[b.n] < planned(b) * 0.6 ? '#7FB8FF' : '#5FD39A' }} />
                  )}
                </div>
              )
            })}
            {curI >= 0 && scrub == null && <div className="stl-head-line" style={{ left: xs[curI] }} />}
            {scrub != null && <div className="stl-head-line scrub" style={{ left: (() => { const i = Math.floor(scrub); const f = scrub - i; return (xs[i] ?? 0) + f * (widths[i] ?? 0) })() }} />}
          </div>
          <div className="stl-lanes">
            {lanes.map((e) => {
              let x0 = xOf(e.in, false)
              let x1 = xOf(e.out, true)
              if (life?.id === e.id) {
                if (life.which === 'in') x0 = life.x
                else x1 = life.x
              }
              const sel = m.sel.includes(e.id)
              const grab = (which: 'in' | 'out') => (ev: React.PointerEvent) => {
                ev.stopPropagation()
                ;(ev.target as HTMLElement).setPointerCapture(ev.pointerId)
                setLife({ id: e.id, which, x: contentX(ev.clientX) })
              }
              return (
                <div key={e.id} className="stl-lane">
                  <div
                    className={`stl-life${sel ? ' on' : ''}`}
                    style={{ left: x0, width: Math.max(8, x1 - x0 - 3) }}
                    onClick={() => onSelectEl(e.id)}
                    onPointerMove={(ev) => life?.id === e.id && setLife({ ...life, x: contentX(ev.clientX) })}
                    onPointerUp={(ev) => {
                      if (life?.id !== e.id) return
                      const x = contentX(ev.clientX)
                      setLife(null)
                      const i = xToIndex(x)
                      const n = i >= order.length ? null : order[i]
                      if (life.which === 'in') onLife(e.id, 'in', i === 0 ? null : n)
                      else onLife(e.id, 'out', n)
                    }}
                    title={`${e.id}: ${e.in ?? 'start'} → ${e.out ?? 'end'} · drag the ends`}
                  >
                    <i className="grab l" onPointerDown={grab('in')} />
                    <span>{e.label || e.id}</span>
                    <i className="grab r" onPointerDown={grab('out')} />
                  </div>
                </div>
              )
            })}
            {!lanes.length && <div className="stl-empty">Elements that appear or leave (data-in / data-out) show here as bars: drag their ends to retime them.</div>}
          </div>
        </div>
      </div>
    </div>
  )
}
