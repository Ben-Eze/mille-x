// P12.5 · What got done, as a density graph: x = time (the last week / month / year up to now), y = tickets done per
// day, smoothed. Each project's rate is a band in its colour, stacked, so the top edge is the total; a tick along the
// bottom for each ticket. Hover (or tap) shows that day's counts; click (or tap again) jumps the calendar there.
// Data in, callbacks out: the laptop pane and the phone / iPad apps alike.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { dayKey, fromDayKey, startOfDay, weekStart, type CalData, type DoneDay } from '@shared/calendar'
import { DONE_RANGES, dateTicks, doneDensity, doneMarks, niceMax, type DoneRange } from '@shared/doneDensity'
import { MONTHS, WEEKDAYS } from '@shared/when'
import { projectName, useColours } from './CalParts'
import './DoneGraph.css'

const KEY = 'millex.calDoneRange'
const readRange = (): DoneRange => {
  try {
    const v = localStorage.getItem(KEY) as DoneRange | null
    return v && DONE_RANGES.includes(v) ? v : 'month'
  } catch {
    return 'month'
  }
}
const saveRange = (r: DoneRange): void => {
  try {
    localStorage.setItem(KEY, r)
  } catch {
    /* private window: the choice just isn't remembered */
  }
}

const LABEL: Record<DoneRange, string> = { week: 'Week', month: 'Month', year: 'Year' }
const DAY = 86_400_000
/** a rate, short: "2", "1.5", "0.25" */
const rate = (v: number): string => (v >= 10 ? v.toFixed(0) : v >= 1 ? String(Math.round(v * 10) / 10) : String(Math.round(v * 100) / 100))
const dayWords = (d: Date): string => `${WEEKDAYS[d.getDay()].slice(0, 3)} ${d.getDate()} ${MONTHS[d.getMonth()]}`

export function DoneGraph({ data, now, only, onDay, compact }: { data: CalData; now: Date; only?: Set<string> | null; onDay?: (d: Date) => void; compact?: boolean }): ReactNode {
  const colour = useColours(data)
  const [range, setRange] = useState<DoneRange>(readRange)
  const [hover, setHover] = useState<number | null>(null) // x, px
  const [focus, setFocus] = useState<string | null>(null) // a project, from the key
  const armed = useRef<string | null>(null) // touch: the day the crosshair was on before this tap
  const box = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(0)

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    setW(Math.round(el.getBoundingClientRect().width))
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  useEffect(() => setHover(null), [range])

  const minute = Math.floor(now.getTime() / 60_000)
  const n = Math.max(60, Math.min(480, Math.round(w / 3)))
  const g = useMemo(() => doneDensity(data.tickets, range, now, { only, n }), [data.tickets, range, minute, only, n])
  const marks = useMemo(() => doneMarks(data.tickets, only).filter((m) => m.t >= g.bounds.from.getTime() && m.t <= now.getTime()), [data.tickets, only, g])

  // geometry: plot area inside the svg
  const H = compact ? 118 : 148
  const PT = 14
  const PB = 18
  const PL = 2
  const PR = 8
  const pw = Math.max(1, w - PL - PR)
  const ph = H - PT - PB
  const from = g.bounds.from.getTime()
  const to = now.getTime()
  const ymax = niceMax(g.peak * 1.08)
  const X = (t: number): number => PL + ((t - from) / (to - from)) * pw
  const Y = (v: number): number => PT + (1 - v / ymax) * ph
  const T = (x: number): number => from + ((x - PL) / pw) * (to - from)

  // stacked bands, most done at the bottom
  const layers = useMemo(() => {
    const base = g.xs.map(() => 0)
    return g.per.map((p) => {
      const lo = base.slice()
      for (let i = 0; i < base.length; i++) base[i] += p.ys[i]
      return { slug: p.slug, count: p.count, lo, hi: base.slice() }
    })
  }, [g])
  const pts = (ys: number[]): string[] => ys.map((y, i) => `${X(g.xs[i]).toFixed(1)},${Y(y).toFixed(1)}`)
  const line = (ys: number[]): string => `M${pts(ys).join('L')}`
  const area = (lo: number[], hi: number[]): string => `M${pts(hi).join('L')}L${pts(lo).reverse().join('L')}Z`

  const ticks = w > 0 ? dateTicks(g.bounds.from, now, pw, compact ? 52 : 64) : []
  const tickLabel = (d: Date): string =>
    range === 'week' ? WEEKDAYS[d.getDay()].slice(0, 3) : range === 'month' ? `${d.getDate()} ${MONTHS[d.getMonth()]}` : d.getMonth() === 0 ? String(d.getFullYear()) : MONTHS[d.getMonth()]
  // a day's name sits over its middle (the tick marks its midnight); a month's at its 1st
  const labelX = (d: Date): number => X(range === 'year' ? d.getTime() : d.getTime() + DAY / 2)
  // weekends, shaded on a week or a month
  const weekends: { x: number; w: number }[] = []
  if (range !== 'year' && w > 0) {
    for (const d of g.days) {
      const day = fromDayKey(d.day)
      if (day.getDay() !== 6 && day.getDay() !== 0) continue
      const a = Math.max(from, day.getTime())
      const b = Math.min(to, day.getTime() + DAY)
      if (b > a) weekends.push({ x: X(a), w: X(b) - X(a) })
    }
  }

  // the day under the crosshair
  const hoverT = hover == null ? null : Math.max(from, Math.min(to, T(hover)))
  const hoverDay = hoverT == null ? null : dayKey(new Date(hoverT))
  const hoverIdx = hoverT == null ? -1 : Math.round(((hoverT - from) / (to - from)) * (g.xs.length - 1))
  // what got done then: that day (a week or a month), that day's week (a year, where single days are mostly empty)
  const span = useMemo((): { label: string; sum: DoneDay } | null => {
    if (!hoverDay) return null
    const d0 = fromDayKey(hoverDay)
    if (range !== 'year') return { label: dayWords(d0), sum: g.days.find((d) => d.day === hoverDay) ?? { day: hoverDay, per: {}, total: 0 } }
    const a = weekStart(d0)
    const b = new Date(a.getFullYear(), a.getMonth(), a.getDate() + 6)
    const keys = new Set(Array.from({ length: 7 }, (_, i) => dayKey(new Date(a.getFullYear(), a.getMonth(), a.getDate() + i))))
    const sum: DoneDay = { day: hoverDay, per: {}, total: 0 }
    for (const d of g.days) {
      if (!keys.has(d.day)) continue
      sum.total += d.total
      for (const [s, k] of Object.entries(d.per)) sum.per[s] = (sum.per[s] ?? 0) + k
    }
    const label = a.getMonth() === b.getMonth() ? `${a.getDate()}–${b.getDate()} ${MONTHS[b.getMonth()]}` : `${a.getDate()} ${MONTHS[a.getMonth()]}–${b.getDate()} ${MONTHS[b.getMonth()]}`
    return { label, sum }
  }, [hoverDay, range, g])
  const day = span?.sum

  const pointX = (e: React.PointerEvent): number => e.clientX - (box.current?.getBoundingClientRect().left ?? 0)
  const dayAt = (x: number): Date => startOfDay(new Date(Math.max(from, Math.min(to, T(x)))))
  const onDown = (e: React.PointerEvent): void => {
    if (e.pointerType === 'mouse') return
    armed.current = hoverDay
    setHover(pointX(e))
  }
  const onUp = (e: React.PointerEvent): void => {
    const x = pointX(e)
    if (e.pointerType === 'mouse') onDay?.(dayAt(x))
    else if (armed.current && armed.current === dayKey(dayAt(x))) onDay?.(dayAt(x)) // a second tap on the same day
  }

  const prevWord = compact ? '' : ` vs prev. ${range}`
  const delta = g.delta === 0 ? '±0' : g.delta > 0 ? `+${g.delta}` : `−${-g.delta}`
  const keyN = compact ? 4 : 6
  const dim = (slug: string): boolean => focus != null && focus !== slug
  const tipLeft = hover != null && hover > w - 150

  return (
    <div className={`done-graph${compact ? ' compact' : ''}`} data-spec-id="P12.5">
      <div className="dg-head">
        <span className="dg-total" title={`${g.count} done in the last ${g.bounds.days} days`}>
          <strong>{g.count}</strong> done
        </span>
        <span className={`dg-delta ${g.delta > 0 ? 'up' : g.delta < 0 ? 'down' : ''}`} title={`${g.prev} in the ${g.bounds.days} days before`}>
          {delta}
          {prevWord && <span className="dg-vs">{prevWord}</span>}
        </span>
        <span className="grow" />
        <div className="dg-seg" role="group">
          {DONE_RANGES.map((r) => (
            <button
              key={r}
              className={r === range ? 'on' : ''}
              title={`Last ${r === 'week' ? '7 days' : r === 'month' ? '30 days' : '365 days'}`}
              onClick={() => {
                saveRange(r)
                setRange(r)
              }}
            >
              {compact ? LABEL[r][0] : LABEL[r]}
            </button>
          ))}
        </div>
      </div>

      <div
        className="dg-plot"
        ref={box}
        style={{ height: H }}
        onPointerMove={(e) => setHover(pointX(e))}
        onPointerDown={onDown}
        onPointerUp={onUp}
        onPointerLeave={(e) => e.pointerType === 'mouse' && setHover(null)}
      >
        {w > 0 && (
          <svg width={w} height={H} viewBox={`0 0 ${w} ${H}`} role="img" aria-label={`${g.count} tickets done in the last ${g.bounds.days} days`}>
            {weekends.map((r, i) => <rect key={i} className="dg-weekend" x={r.x} y={PT} width={r.w} height={ph} />)}
            <line className="dg-grid" x1={PL} x2={PL + pw} y1={PT} y2={PT} />
            <line className="dg-grid" x1={PL} x2={PL + pw} y1={Y(ymax / 2)} y2={Y(ymax / 2)} />
            <text className="dg-ylab" x={PL + 2} y={PT - 4}>{rate(ymax)}/day</text>
            {ticks.map((d) => (
              <g key={d.getTime()}>
                <line className="dg-tick" x1={X(d.getTime())} x2={X(d.getTime())} y1={PT + ph} y2={PT + ph + 3} />
                {labelX(d) < PL + pw - (compact ? 30 : 38) && (
                  <text className="dg-xlab" x={Math.max(PL + 12, labelX(d))} y={H - 4} textAnchor="middle">{tickLabel(d)}</text>
                )}
              </g>
            ))}
            <text className="dg-xlab today" x={PL + pw + PR - 1} y={H - 4} textAnchor="end">today</text>

            {layers.map((l) => (
              <path key={`a${l.slug}`} className={`dg-band${dim(l.slug) ? ' dim' : ''}`} d={area(l.lo, l.hi)} style={{ fill: colour(l.slug).accent }} />
            ))}
            {layers.map((l) => (
              <path key={`l${l.slug}`} className={`dg-edge${dim(l.slug) ? ' dim' : ''}`} d={line(l.hi)} style={{ stroke: colour(l.slug).accent }} />
            ))}
            {layers.length > 1 && <path className="dg-totline" d={line(g.total)} />}
            <line className="dg-base" x1={PL} x2={PL + pw} y1={PT + ph} y2={PT + ph} />
            {/* a tick for each ticket done */}
            {marks.map((m, i) => (
              <line key={i} className={`dg-rug${dim(m.slug) ? ' dim' : ''}`} x1={X(m.t)} x2={X(m.t)} y1={PT + ph - 5} y2={PT + ph} style={{ stroke: colour(m.slug).accent }} />
            ))}
            {g.count > 0 && <circle className="dg-now" cx={X(to)} cy={Y(g.total[g.total.length - 1])} r={3} />}
            {g.count === 0 && <text className="dg-empty" x={PL + pw / 2} y={PT + ph / 2} textAnchor="middle">nothing done</text>}

            {hover != null && hoverIdx >= 0 && (
              <g className="dg-cross">
                <line x1={X(g.xs[hoverIdx])} x2={X(g.xs[hoverIdx])} y1={PT} y2={PT + ph} />
                {layers.map((l) => (
                  <circle key={l.slug} cx={X(g.xs[hoverIdx])} cy={Y(l.hi[hoverIdx])} r={3} style={{ fill: colour(l.slug).accent }} />
                ))}
              </g>
            )}
          </svg>
        )}
        {hover != null && hoverDay && (
          <div className={`dg-tip${tipLeft ? ' left' : ''}`} style={{ left: hover }}>
            <div className="dg-tip-day">{span?.label}</div>
            <div className="dg-tip-n">
              <strong>{day?.total ?? 0}</strong> done <span className="faint">· {rate(g.total[hoverIdx] ?? 0)}/day</span>
            </div>
            {Object.entries(day?.per ?? {})
              .sort((a, b) => b[1] - a[1])
              .map(([s, k]) => (
                <div key={s} className="dg-tip-p">
                  <i style={{ background: colour(s).accent }} />
                  <span className="nm">{projectName(data, s || undefined)}</span>
                  <span className="dg-n">{k}</span>
                </div>
              ))}
          </div>
        )}
      </div>

      {g.per.some((p) => p.count > 0) && (
        <div className="dg-key">
          {g.per.filter((p) => p.count > 0).slice(0, keyN).map((p) => (
            <span key={p.slug} className={`dg-key-p${dim(p.slug) ? ' dim' : ''}`} onMouseEnter={() => setFocus(p.slug)} onMouseLeave={() => setFocus(null)}>
              <i style={{ background: colour(p.slug).accent }} />
              {projectName(data, p.slug || undefined)}
              <span className="dg-n">{p.count}</span>
            </span>
          ))}
          {g.per.filter((p) => p.count > 0).length > keyN && <span className="dg-key-more">+{g.per.filter((p) => p.count > 0).length - keyN}</span>}
        </div>
      )}
    </div>
  )
}
