// P12 · The calendar's parts, for the laptop pane and the phone/iPad apps alike (no app state here: data in,
// callbacks out). P12.2 the week (the next seven days) and the month grid, P12.3 the agenda, P12.5 the done ribbon,
// the chips, and scrolling through time with the wheel.
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Icon, type IconName } from '@/components/iconSet'
import { byDay, calEntries, dayKey, doneHistory, EVENT_TYPE, fromDayKey, startOfDay, weekStart, type CalData, type CalEntry, type DoneDay } from '@shared/calendar'
import { NO_PROJECT, projectColour, type ProjectColour } from '@shared/projectColours'
import { MONTHS, WEEKDAYS, clock, dayDiff, dayLabel } from '@shared/when'
import './calendar.css'

export const addDays = (d: Date, n: number): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)

/** slug → the project's colour (neutral for none, or a project that's gone). */
export function useColours(data: CalData | null): (slug?: string) => ProjectColour {
  return useMemo(() => {
    const m = new Map((data?.projects ?? []).map((p) => [p.slug, projectColour(p)]))
    return (slug?: string) => (slug ? (m.get(slug) ?? projectColour({ slug })) : NO_PROJECT)
  }, [data?.projects])
}
export const projectName = (data: CalData | null, slug?: string): string => (slug ? (data?.projects.find((p) => p.slug === slug)?.name ?? slug) : 'No project')

/** The icon an entry gets: its event type's, a flag for a ticket's deadline, a bell for a reminder, ✓ for done. */
export function entryIcon(e: CalEntry): { icon: IconName; colour: string } {
  if (e.kind === 'done') return { icon: 'review', colour: '#5FD39A' }
  if (e.kind === 'deadline') return { icon: 'flag', colour: e.doneTicket ? '#5FD39A' : '#FF8A8A' }
  if (e.kind === 'remind') return { icon: 'bell', colour: '#E8C547' }
  const t = EVENT_TYPE[e.type]
  return { icon: t.icon as IconName, colour: t.colour }
}

/** "10:00", "10:00–11:30", or nothing for a whole day */
export const entryTime = (e: CalEntry): string => (e.allDay ? '' : e.end && e.end.getTime() - e.at.getTime() >= 15 * 60_000 && dayKey(e.end) === dayKey(e.at) ? `${clock(e.at)}–${clock(e.end)}` : clock(e.at))

/** Right-click (laptop) on an entry: where, for the bin that appears there. */
export type EntryContext = (e: CalEntry, x: number, y: number) => void

/** One line on a day: icon (type), time, title; the project's colour down its left edge. `detail` 2 (a roomy day in
 *  the week view): a small card with the time range, the title over two lines, and the project, ticket and notes. */
export function EntryChip({ e, colour, sel, onClick, wide, detail, project, draggable, onDragStart, onContext }: { e: CalEntry; colour: ProjectColour; sel?: boolean; onClick?: () => void; wide?: boolean; detail?: 0 | 1 | 2; project?: string; draggable?: boolean; onDragStart?: (ev: React.DragEvent) => void; onContext?: EntryContext }): ReactNode {
  const ic = entryIcon(e)
  const cls = ['cal-e', `k-${e.kind}`, sel ? 'sel' : '', e.overdue ? 'overdue' : '', e.ringing ? 'ringing' : '', e.doneTicket ? 'struck' : '', e.allDay ? 'allday' : '', e.cont ? 'cont' : '', e.project ? '' : 'noproj', detail === 2 ? 'card' : ''].filter(Boolean).join(' ')
  const t = entryTime(e)
  if (detail !== undefined) wide = detail >= 1
  const ctxMenu = onContext && e.kind !== 'done' ? (ev: React.MouseEvent): void => {
    ev.preventDefault()
    ev.stopPropagation()
    onContext(e, ev.clientX, ev.clientY)
  } : undefined
  if (detail === 2) {
    const note = e.event?.notes?.split('\n')[0]
    return (
      <div className={cls} style={{ '--pc': colour.accent } as CSSProperties} onClick={(ev) => { ev.stopPropagation(); onClick?.() }} onContextMenu={ctxMenu} draggable={draggable} onDragStart={onDragStart} data-spec-id="P12.1" title={e.title}>
        <span className="cal-c-top">
          <span className="cal-e-ic" style={{ color: ic.colour }}><Icon name={ic.icon} size={14} /></span>
          <span className="cal-e-t">{e.cont ? '↳ continues' : t || 'all day'}</span>
          {e.key && <span className="cal-e-k mono">{e.key}</span>}
        </span>
        <span className="cal-c-title">{e.title}</span>
        {(project || note) && <span className="cal-c-meta">{[project, note].filter(Boolean).join(' · ')}</span>}
      </div>
    )
  }
  return (
    <div
      className={cls}
      style={{ '--pc': colour.accent } as CSSProperties}
      onContextMenu={ctxMenu}
      onClick={(ev) => {
        ev.stopPropagation()
        onClick?.()
      }}
      draggable={draggable}
      onDragStart={onDragStart}
      title={`${e.key ? `${e.key} · ` : ''}${e.title}${t ? ` · ${t}` : ''}${e.kind === 'deadline' ? ' · deadline' : e.kind === 'remind' ? ' · reminder' : e.kind === 'done' ? ' · done' : ` · ${EVENT_TYPE[e.type].label}`}`}
      data-spec-id="P12.1"
    >
      <span className="cal-e-ic" style={{ color: ic.colour }}><Icon name={ic.icon} size={wide ? 14 : 12} /></span>
      {t && !e.cont && <span className="cal-e-t">{wide ? t : clock(e.at)}</span>}
      {e.key && wide && <span className="cal-e-k mono">{e.key}</span>}
      <span className="cal-e-n">{e.cont ? `↳ ${e.title}` : e.title}</span>
    </div>
  )
}

// ------------------------------------------------------------------------------------------------ P12.2 grid

export interface GridProps {
  data: CalData
  /** Monday of the first row */
  from: Date
  weeks: number
  now: Date
  history?: boolean
  only?: Set<string> | null
  sel?: string | null
  /** the month being shown (month view: other months' days are dimmed) */
  month?: number
  /** at most this many lines a day (the rest: "+N more") */
  max?: number
  onDay?: (d: Date) => void
  onEntry?: (e: CalEntry) => void
  /** drag an entry to another day (laptop) */
  onMove?: (id: string, day: Date) => void
  canDrag?: (e: CalEntry) => boolean
  /** right-click an entry (laptop): the bin */
  onContext?: EntryContext
}

export function WeeksGrid({ data, from, weeks, now, history, only, sel, month, max = 6, onDay, onEntry, onMove, canDrag, onContext }: GridProps): ReactNode {
  const colour = useColours(data)
  const to = addDays(from, weeks * 7)
  const days = useMemo(() => byDay(calEntries(data, from, to, { history, now, only })), [data, from.getTime(), weeks, history, now.getTime() - (now.getTime() % 60_000), only])
  const done = useMemo(() => (history ? doneByDay(data, from, to, only) : null), [data, history, from.getTime(), weeks, only])
  return (
    <div className="cal-grid" data-spec-id="P12.2" style={{ gridTemplateRows: `auto repeat(${weeks}, minmax(0, 1fr))` }}>
      {WEEKDAYS.slice(1).concat(WEEKDAYS[0]).map((w, i) => <div key={w} className={`cal-wd${i >= 5 ? ' wkend' : ''}`}>{w.slice(0, 3)}</div>)}
      {Array.from({ length: weeks * 7 }, (_, i) => {
        const d = addDays(from, i)
        const k = dayKey(d)
        const list = days.get(k) ?? []
        const n = dayDiff(d, now)
        const shown = list.filter((e) => e.kind !== 'done').slice(0, max)
        const hiddenCount = list.filter((e) => e.kind !== 'done').length - shown.length
        const dd = done?.get(k)
        const cls = ['cal-day', n === 0 ? 'today' : '', n < 0 ? 'past' : '', d.getDay() === 0 || d.getDay() === 6 ? 'wkend' : '', month !== undefined && d.getMonth() !== month ? 'other' : ''].filter(Boolean).join(' ')
        return (
          <div
            key={k}
            className={cls}
            onClick={() => onDay?.(d)}
            onDragOver={onMove ? (ev) => ev.dataTransfer.types.includes('text/millex-cal') && (ev.preventDefault(), ev.currentTarget.classList.add('drop')) : undefined}
            onDragLeave={(ev) => ev.currentTarget.classList.remove('drop')}
            onDrop={
              onMove
                ? (ev) => {
                    ev.currentTarget.classList.remove('drop')
                    const id = ev.dataTransfer.getData('text/millex-cal')
                    if (id) onMove(id, d)
                  }
                : undefined
            }
          >
            <div className="cal-day-head">
              <span className="cal-dn">{d.getDate() === 1 || i === 0 ? `${d.getDate()} ${MONTHS[d.getMonth()]}` : d.getDate()}</span>
              {n === 0 && <span className="cal-today">today</span>}
              {n === 1 && <span className="cal-soon">tomorrow</span>}
              {dd && <DoneTally per={dd} colour={colour} />}
            </div>
            <div className="cal-day-list">
              {shown.map((e) => (
                <EntryChip
                  key={e.id}
                  e={e}
                  colour={colour(e.project)}
                  sel={sel === e.id}
                  onClick={() => onEntry?.(e)}
                  draggable={!!onMove && (canDrag?.(e) ?? true)}
                  onDragStart={(ev) => ev.dataTransfer.setData('text/millex-cal', e.id)}
                  onContext={onContext}
                />
              ))}
              {hiddenCount > 0 && <span className="cal-more">+{hiddenCount} more</span>}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function doneByDay(data: CalData, from: Date, to: Date, only?: Set<string> | null): Map<string, Record<string, number>> {
  const m = new Map<string, Record<string, number>>()
  for (const t of data.tickets) {
    if (t.status !== 'done' || !t.done || (only && !only.has(t.slug))) continue
    const d = new Date(t.done)
    if (d < from || d >= to) continue
    const per = m.get(dayKey(d)) ?? {}
    per[t.slug] = (per[t.slug] ?? 0) + 1
    m.set(dayKey(d), per)
  }
  return m
}

/** What got done that day, as a tally of small ticks in each project's colour (P12.5 in the grid). */
function DoneTally({ per, colour }: { per: Record<string, number>; colour: (s?: string) => ProjectColour }): ReactNode {
  const total = Object.values(per).reduce((a, b) => a + b, 0)
  const ticks = Object.entries(per).flatMap(([slug, n]) => Array.from({ length: n }, () => colour(slug).accent))
  return (
    <span className="cal-tally" title={`${total} done`}>
      {ticks.slice(0, 8).map((c, i) => <i key={i} style={{ background: c }} />)}
      {total > 8 && <b>+{total - 8}</b>}
    </span>
  )
}

// ------------------------------------------------------------------------------------------------ P12.3 agenda

/** Day by day from `from`: "Today", "Tomorrow", "This Friday (5th Dec)"… Empty days are left out (a gap says how
 *  many); today always shows. */
export function Agenda({ data, from, days, now, history, only, sel, onEntry, onDay, onContext }: { data: CalData; from: Date; days: number; now: Date; history?: boolean; only?: Set<string> | null; sel?: string | null; onEntry?: (e: CalEntry) => void; onDay?: (d: Date) => void; onContext?: EntryContext }): ReactNode {
  const colour = useColours(data)
  const to = addDays(from, days)
  const list = useMemo(() => byDay(calEntries(data, from, to, { history, now, only })), [data, from.getTime(), days, history, only, Math.floor(now.getTime() / 60_000)])
  const out: ReactNode[] = []
  let gap = 0
  for (let i = 0; i < days; i++) {
    const d = addDays(from, i)
    const es = list.get(dayKey(d)) ?? []
    const today = dayDiff(d, now) === 0
    if (!es.length && !today) {
      gap++
      continue
    }
    if (gap) out.push(<div key={`g${i}`} className="cal-ag-gap">{gap === 1 ? 'a day with nothing on' : `${gap} days with nothing on`}</div>)
    gap = 0
    out.push(
      <div key={dayKey(d)} className={`cal-ag-day${today ? ' today' : ''}${dayDiff(d, now) < 0 ? ' past' : ''}`} data-day={dayKey(d)}>
        <button className="cal-ag-head" onClick={() => onDay?.(d)}>
          <strong>{dayLabel(d, now).replace(/ \(.*\)$/, '')}</strong>
          <span className="muted">{`${WEEKDAYS[d.getDay()].slice(0, 3)} ${d.getDate()} ${MONTHS[d.getMonth()]}`}</span>
          <span className="cal-ag-plus" aria-hidden><Icon name="plus" size={14} /></span>
        </button>
        {es.length === 0 && <span className="cal-ag-none">Nothing yet</span>}
        {es.map((e) => <EntryChip key={e.id} e={e} wide colour={colour(e.project)} sel={sel === e.id} onClick={() => onEntry?.(e)} onContext={onContext} />)}
      </div>
    )
  }
  if (gap) out.push(<div key="gend" className="cal-ag-gap">nothing more for {gap} days</div>)
  return <div className="cal-agenda" data-spec-id="P12.3">{out}</div>
}

// ------------------------------------------------------------------------------------------------ P12.5 ribbon

/**
 * What got done, week by week: a column per week (Monday at the top), a square per day. Like a contribution graph,
 * but each square is split into the colours of the projects things got done in, its strength the number done.
 */
export function DoneRibbon({ data, weeks, now, only, onDay, compact }: { data: CalData; weeks: number; now: Date; only?: Set<string> | null; onDay?: (d: Date) => void; compact?: boolean }): ReactNode {
  const colour = useColours(data)
  const h = useMemo(() => doneHistory(data.tickets, weeks, now, only), [data.tickets, weeks, dayKey(now), only])
  const today = dayKey(now)
  const strength = (n: number): number => (n <= 0 ? 0 : Math.min(1, 0.4 + (0.6 * n) / Math.max(3, h.max)))
  const projects = [...new Set(h.days.flat().flatMap((d) => Object.keys(d.per)))]
  return (
    <div className={`cal-ribbon${compact ? ' compact' : ''}`} data-spec-id="P12.5">
      <div className="cal-rb-grid" style={{ gridTemplateColumns: `auto repeat(${weeks}, 1fr)` }}>
        <span />
        {h.days.map((col, w) => {
          const d = fromDayKey(col[0].day)
          const newMonth = w === 0 || d.getDate() <= 7
          return <span key={w} className="cal-rb-month">{newMonth ? MONTHS[d.getMonth()] : ''}</span>
        })}
        {[0, 1, 2, 3, 4, 5, 6].map((row) => (
          <RibbonRow key={row} row={row} days={h.days.map((c) => c[row])} today={today} colour={colour} strength={strength} onDay={onDay} />
        ))}
      </div>
      <div className="cal-rb-sum">
        <span><strong>{h.total}</strong> done in {weeks} weeks</span>
        {h.streak > 1 && <span>· {h.streak}-day streak</span>}
        {h.best && h.total >= 5 && <span className="muted">· most on {h.best}s</span>}
        <span className="grow" />
        {projects.slice(0, compact ? 3 : 6).map((p) => (
          <span key={p} className="cal-rb-key"><i style={{ background: colour(p).accent }} />{projectName(data, p)}</span>
        ))}
      </div>
    </div>
  )
}

function RibbonRow({ row, days, today, colour, strength, onDay }: { row: number; days: DoneDay[]; today: string; colour: (s?: string) => ProjectColour; strength: (n: number) => number; onDay?: (d: Date) => void }): ReactNode {
  return (
    <>
      <span className="cal-rb-wd">{row % 2 === 0 ? ['M', '', 'W', '', 'F', '', 'S'][row] : ''}</span>
      {days.map((d) => {
        const future = d.day > today
        const parts = Object.entries(d.per).sort((a, b) => b[1] - a[1])
        return (
          <button
            key={d.day}
            className={`cal-rb-cell${d.day === today ? ' today' : ''}${future ? ' future' : ''}`}
            disabled={future}
            onClick={() => onDay?.(fromDayKey(d.day))}
            title={`${dayLabel(fromDayKey(d.day))}: ${d.total ? `${d.total} done` : 'nothing done'}${parts.length > 1 ? ` · ${parts.map(([, n]) => n).join(' + ')}` : ''}`}
          >
            {d.total > 0 && (
              <span className="cal-rb-fill" style={{ opacity: strength(d.total) }}>
                {parts.map(([s, n]) => <i key={s} style={{ flex: n, background: colour(s).accent }} />)}
              </span>
            )}
          </button>
        )
      })}
    </>
  )
}

// ------------------------------------------------------------------------------------------------ ranges

export type CalView = 'week' | 'month' | 'agenda'
/** An older saved view ("weeks", before the week became the next seven days) as today's. */
export const asView = (v: string | null | undefined): CalView => (v === 'month' || v === 'agenda' ? v : 'week')

/** What a view shows. Week: seven days from today (offset in days); month: the weeks of a month (offset in months);
 *  agenda: eight weeks (offset in weeks). */
export function viewRange(view: CalView, offset: number, now: Date): { from: Date; weeks: number; month?: number; label: string } {
  if (view === 'week') {
    const from = addDays(startOfDay(now), offset)
    const to = addDays(from, 6)
    const span = from.getMonth() === to.getMonth() ? `${from.getDate()}–${to.getDate()} ${MONTHS[to.getMonth()]}` : `${from.getDate()} ${MONTHS[from.getMonth()]} – ${to.getDate()} ${MONTHS[to.getMonth()]}`
    const rel = offset === 0 ? 'Next 7 days · ' : ''
    const wd = (d: Date): string => WEEKDAYS[d.getDay()].slice(0, 3)
    return { from, weeks: 1, label: `${rel}${offset === 0 ? span : `${wd(from)} ${from.getDate()}${from.getMonth() !== to.getMonth() ? ` ${MONTHS[from.getMonth()]}` : ''} – ${wd(to)} ${to.getDate()} ${MONTHS[to.getMonth()]}`}${to.getFullYear() !== now.getFullYear() ? ` ${to.getFullYear()}` : ''}` }
  }
  if (view === 'month') {
    const first = new Date(now.getFullYear(), now.getMonth() + offset, 1)
    const from = weekStart(first)
    const last = new Date(first.getFullYear(), first.getMonth() + 1, 0)
    const weeks = Math.ceil((dayDiff(last, from) + 1) / 7)
    return { from, weeks, month: first.getMonth(), label: `${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][first.getMonth()]}${first.getFullYear() !== now.getFullYear() ? ` ${first.getFullYear()}` : ''}` }
  }
  const from = addDays(weekStart(now), offset * 7)
  const weeks = view === 'agenda' ? 8 : 5
  const to = addDays(from, weeks * 7 - 1)
  const rel = offset === 0 ? 'This week' : offset === 1 ? 'Next week' : offset === -1 ? 'Last week' : offset > 0 ? `In ${offset} weeks` : `${-offset} weeks ago`
  const span = from.getMonth() === to.getMonth() ? `${from.getDate()}–${to.getDate()} ${MONTHS[to.getMonth()]}` : `${from.getDate()} ${MONTHS[from.getMonth()]} – ${to.getDate()} ${MONTHS[to.getMonth()]}`
  return { from, weeks, label: `${rel} · ${span}${to.getFullYear() !== now.getFullYear() ? ` ${to.getFullYear()}` : ''}` }
}

/** Days, weeks or months from now to show a day: where "jump to" lands. */
export function offsetFor(view: CalView, d: Date, now: Date): number {
  if (view === 'week') return Math.max(dayDiff(startOfDay(d), startOfDay(now)) - 0, -3650)
  if (view === 'month') return (d.getFullYear() - now.getFullYear()) * 12 + d.getMonth() - now.getMonth()
  return Math.floor(dayDiff(startOfDay(d), weekStart(now)) / 7) // whole days, so a clock change can't shift it
}

// ------------------------------------------------------------------------------------------------ P12.2 week

/**
 * P12.2 · The week: the next seven days from `from` (today, unless scrolled), a double line where a new week starts
 * (before Monday). Wide → seven columns side by side; tall (portrait, a phone) → seven rows, one bar a day. What an
 * entry shows follows the room each day has: icon, time and title; then the time range; then a small card with the
 * project, ticket and notes.
 */
export function WeekView({ data, from, now, history, only, sel, onDay, onEntry, onMove, canDrag, onContext, days = 7 }: Omit<GridProps, 'weeks' | 'month' | 'max'> & { days?: number }): ReactNode {
  const colour = useColours(data)
  const box = useRef<HTMLDivElement>(null)
  const [[w, h], setSize] = useState<[number, number]>([0, 0])
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setSize([e.contentRect.width, e.contentRect.height]))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const cols = w >= h * 1.05 && w >= 520
  const cellW = cols ? w / days : w
  const cellH = cols ? h : h / days
  const to = addDays(from, days)
  const list = useMemo(() => byDay(calEntries(data, from, to, { history, now, only })), [data, from.getTime(), days, history, Math.floor(now.getTime() / 60_000), only])
  // the busiest day decides how much each entry can show: cards when there's room for them all, a line each when not
  const busiest = Math.max(1, ...[...list.values()].map((es) => es.filter((e) => e.kind !== 'done').length))
  const detail: 0 | 1 | 2 = cols
    ? cellW >= 96 && (h - 44) / busiest >= 70 ? 2 : cellW >= 96 ? 1 : 0
    : cellH >= 92 && w >= 560 ? 2 : cellH >= 50 ? 1 : 0
  // how many fit in a day before "+N more"
  const lineH = detail === 2 ? 66 : detail === 1 ? (cols ? 40 : 26) : 22
  const max = cols ? Math.max(1, Math.floor((h - 44) / (lineH + 3))) : Math.max(1, Math.floor((w - (detail ? 112 : 70)) / (detail === 2 ? 210 : detail === 1 ? 170 : 120))) * Math.max(1, Math.floor((cellH - 8) / (lineH + 3)))
  const done = useMemo(() => (history ? doneByDay(data, from, to, only) : null), [data, history, from.getTime(), days, only])
  const pname = (slug?: string): string | undefined => (slug ? data.projects.find((p) => p.slug === slug)?.name : undefined)
  return (
    <div
      ref={box}
      className={`cal-week ${cols ? 'cols' : 'rows'} d${detail}`}
      data-spec-id="P12.2"
      style={cols ? { gridTemplateColumns: `repeat(${days}, minmax(0, 1fr))` } : { gridTemplateRows: `repeat(${days}, minmax(0, 1fr))` }}
    >
      {w > 0 &&
        Array.from({ length: days }, (_, i) => {
          const d = addDays(from, i)
          const k = dayKey(d)
          const n = dayDiff(d, now)
          const es = (list.get(k) ?? []).filter((e) => e.kind !== 'done')
          const shown = es.slice(0, es.length > max ? max - 1 : max)
          const dd = done?.get(k)
          const cls = ['cal-wday', n === 0 ? 'today' : '', n < 0 ? 'past' : '', d.getDay() % 6 === 0 ? 'wkend' : '', i > 0 && d.getDay() === 1 ? 'newweek' : ''].filter(Boolean).join(' ')
          return (
            <div
              key={k}
              className={cls}
              onClick={() => onDay?.(d)}
              onDragOver={onMove ? (ev) => ev.dataTransfer.types.includes('text/millex-cal') && (ev.preventDefault(), ev.currentTarget.classList.add('drop')) : undefined}
              onDragLeave={(ev) => ev.currentTarget.classList.remove('drop')}
              onDrop={onMove ? (ev) => { ev.currentTarget.classList.remove('drop'); const id = ev.dataTransfer.getData('text/millex-cal'); if (id) onMove(id, d) } : undefined}
            >
              <div className="cal-wday-head">
                <strong>{n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : WEEKDAYS[d.getDay()].slice(0, 3)}</strong>
                <span className="cal-wday-date">{d.getDate()}{d.getDate() === 1 || i === 0 || detail > 0 ? ` ${MONTHS[d.getMonth()]}` : ''}</span>
                {dd && <DoneTally per={dd} colour={colour} />}
              </div>
              <div className="cal-wday-list">
                {shown.map((e) => (
                  <EntryChip
                    key={e.id}
                    e={e}
                    detail={detail}
                    project={pname(e.project)}
                    colour={colour(e.project)}
                    sel={sel === e.id}
                    onClick={() => onEntry?.(e)}
                    draggable={!!onMove && (canDrag?.(e) ?? true)}
                    onDragStart={(ev) => ev.dataTransfer.setData('text/millex-cal', e.id)}
                    onContext={onContext}
                  />
                ))}
                {es.length > shown.length && <span className="cal-more">+{es.length - shown.length} more</span>}
              </div>
            </div>
          )
        })}
    </div>
  )
}

/**
 * Scrolling through time with the wheel or a trackpad (week: a day per notch, smoothly; month: a month per flick,
 * with a pause so a trackpad's coasting doesn't race on). Returns an onWheel handler.
 */
export function useTimeWheel(view: CalView, step: (n: number) => void): (e: React.WheelEvent) => void {
  const st = useRef({ acc: 0, t: 0, hold: 0 })
  return (e) => {
    if (view === 'agenda') return
    const raw = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX
    const d = raw * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 400 : 1)
    const s = st.current
    const t = performance.now()
    if (t - s.t > 250) s.acc = 0
    s.t = t
    if (view === 'month') {
      if (t < s.hold) return
      s.acc += d
      if (Math.abs(s.acc) >= 60) {
        step(Math.sign(s.acc))
        s.acc = 0
        s.hold = t + 450
      }
      return
    }
    s.acc += d
    const per = 100
    if (Math.abs(s.acc) >= per) {
      const n = Math.trunc(s.acc / per)
      s.acc -= n * per
      step(n)
    }
  }
}
