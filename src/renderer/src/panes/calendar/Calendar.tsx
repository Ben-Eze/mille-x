// P12 · Calendar pane (Alt+-): one calendar for the whole account. Events (typed or picked), every project's ticket
// deadlines and reminders, and (H) the history of what got done. Week view first: the next seven days, as that's
// where nearly everything is; Month and Agenda for the rest; the wheel scrolls through time. Click a day to add, an
// entry to change it, drag an entry to another day to move it, right-click it for the bin. Type "Lunch with Sam fri
// 1pm" in the box and Enter adds it straight away; + Event (or no time) carries what's typed into the form.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { calEntries, dayKey, draftEvent, parseQuickAdd, type CalEntry, type CalEvent } from '@shared/calendar'
import { dayDiff, whenLabel } from '@shared/when'
import { EVENT_TYPE } from '@shared/calendar'
import { PaneHeader, usePaneCtx } from '../PaneFrame'
import { useStore, type PaneStates } from '@/state/store'
import { useData } from '@/state/data'
import { deleteEvent, installCalendarSync, revealTicket, saveEvent, setTicketWhen, useCal } from '@/state/calendar'
import { run, tooltip } from '@/commands/registry'
import { Keys, Seg } from '@/components/ui'
import { Icon } from '@/components/icons'
import { DoneGraph } from '@/components/calendar/DoneGraph'
import { Agenda, WeekView, WeeksGrid, addDays, offsetFor, useColours, useTimeWheel, viewRange, type EntryContext } from '@/components/calendar/CalParts'
import { EventForm, TicketWhen } from '@/components/calendar/EventForm'
import './calendar-pane.css'

type St = PaneStates['calendar']
const S = useStore.getState
export const calSet = (patch: Partial<St>): void => {
  S().setPane('calendar', patch)
  const c = S().panes.calendar
  localStorage.setItem('millex.calendar', JSON.stringify({ view: c.view, hidden: c.hidden }))
}

/** P12.4 · open the form for a new event (from a day, a typed text, or Ctrl+Alt+E anywhere). */
export function newEvent(draft: Partial<CalEvent> = {}): void {
  // no start unless one was given: the form picks a default, and what's typed then decides
  calSet({ form: { draft }, sel: null })
  if (!S().layout.focus.slots.includes('calendar')) S().openPane('calendar')
}

/** Quick add: what's typed with a time goes straight in; without one, the form opens with it. */
export async function quickAdd(text: string): Promise<boolean> {
  const q = parseQuickAdd(text)
  if (!q.start || !q.title) {
    newEvent({ title: text.trim(), type: q.type })
    return false
  }
  // Account-wide, like the calendar: a project can be picked in the form
  const e = await saveEvent({ ...draftEvent(q), title: q.title })
  const when = q.allDay ? whenLabel(e.start).replace(/, \d+:\d+$/, '') : whenLabel(e.start)
  S().toast(`Added ${EVENT_TYPE[e.type].label.toLowerCase()}: ${e.title} · ${when}`, 'ok')
  // show it (highlighted, not opened: the side panel is for changing it)
  const c = S().panes.calendar
  const r = viewRange(c.view, c.offset, new Date())
  const at = new Date(e.start)
  const inView = at.getTime() >= r.from.getTime() && at.getTime() < addDays(r.from, r.weeks * 7).getTime()
  calSet({ ...(inView ? {} : { offset: offsetFor(c.view, at, new Date()) }), sel: `${e.id}@${dayKey(at)}` })
  return true
}

export function Calendar(): ReactNode {
  const st = useStore((s) => s.panes.calendar)
  const data = useCal((s) => s.data)
  const current = useData((s) => s.data?.project.slug)
  const ctx = usePaneCtx()
  const [now, setNow] = useState(() => new Date())
  const [text, setText] = useState('')
  const box = useRef<HTMLInputElement>(null)
  useEffect(() => installCalendarSync(), [])
  useEffect(() => {
    const i = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(i)
  }, [])
  const colour = useColours(data)
  const only = useMemo(() => (st.hidden.length && data ? new Set(['', ...data.projects.map((p) => p.slug)].filter((s) => !st.hidden.includes(s))) : null), [st.hidden, data?.projects])
  const r = viewRange(st.view, st.offset, now)
  const entries = useMemo(() => (data ? calEntries(data, addDays(r.from, -7), addDays(r.from, r.weeks * 7 + 7), { history: st.history, now, only }) : []), [data, r.from.getTime(), r.weeks, st.history, only, now])
  const selEntry = st.sel ? entries.find((e) => e.id === st.sel) ?? null : null
  // a ticket's date opens its panel; an event is only highlighted until it's clicked (which opens the form)
  const ticketSel = selEntry && selEntry.kind !== 'event' ? selEntry : null
  const [binAt, setBinAt] = useState<{ e: CalEntry; x: number; y: number } | null>(null)
  const onContext: EntryContext = (e, x, y) => setBinAt({ e, x, y })
  useEffect(() => {
    if (!binAt) return
    const close = (): void => setBinAt(null)
    const key = (ev: KeyboardEvent): void => void (ev.key === 'Escape' && setBinAt(null))
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', key)
    window.addEventListener('wheel', close)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', key)
      window.removeEventListener('wheel', close)
    }
  }, [binAt])
  /** The bin: an event goes to calendar\_trash; a ticket's deadline or reminder is taken off it. */
  const binIt = async (e: CalEntry): Promise<void> => {
    setBinAt(null)
    if (e.kind === 'event' && e.event) {
      await deleteEvent(e.event.id)
      if (st.form?.draft.id === e.event.id) calSet({ form: null, sel: null })
      S().toast(`Deleted “${e.title}”${e.event.repeat ? ' (every repeat)' : ''} · kept in calendar\\_trash`, 'ok')
    } else if ((e.kind === 'deadline' || e.kind === 'remind') && e.project && e.key) {
      await setTicketWhen(e.project, e.key, e.kind === 'deadline' ? { deadline: null } : { remind: null })
      S().toast(`${e.key}: ${e.kind === 'deadline' ? 'deadline' : 'reminder'} removed`, 'ok')
    }
  }
  const wheel = useTimeWheel(st.view, (n) => calSet({ offset: S().panes.calendar.offset + n }))
  const thisWeek = data ? calEntries(data, addDays(now, 0), addDays(now, 7), { now, only }).filter((e) => e.kind !== 'done').length : 0
  const side = ctx.width >= 900
  const panel = st.form || ticketSel
  // + Event while something's typed in the small box: it goes into the form's (one box, not two)
  const newFromBox = (): void => {
    const t = text.trim()
    if (!t) return run('calendar.new')
    newEvent({ title: t, type: parseQuickAdd(t).type })
    setText('')
  }
  const formOpenNew = !!st.form && !st.form.draft.id
  const showMain = side || !panel

  // Esc closes the panel when nothing else is open
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const s = S()
      if (e.key !== 'Escape' || s.overlay || s.layout.focus.active !== 'calendar') return
      if (!s.panes.calendar.form && !s.panes.calendar.sel) {
        // nothing open: Esc closes the done graph
        if (s.panes.calendar.history) calSet({ history: false })
        return
      }
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && !el.closest('.cal-form')) return el.blur()
      calSet({ form: null, sel: null })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const openEntry = (e: CalEntry): void => {
    if (e.kind === 'event' && e.event) calSet({ form: { draft: e.event, occ: e.at.toISOString() }, sel: e.id })
    else calSet({ sel: e.id, form: null })
  }
  const onDay = (d: Date): void => newEvent(draftEvent({ day: d }))

  /** Drag to another day: an event keeps its time of day (and length); a ticket's date likewise. */
  const onMove = (id: string, day: Date): void => {
    const e = entries.find((x) => x.id === id)
    if (!e) return
    const shift = dayDiff(day, e.at)
    if (!shift) return
    const move = (iso: string): string => {
      const d = new Date(iso)
      return new Date(d.getFullYear(), d.getMonth(), d.getDate() + shift, d.getHours(), d.getMinutes()).toISOString()
    }
    if (e.kind === 'event' && e.event) {
      void saveEvent({ ...e.event, start: move(e.event.start), end: e.event.end ? move(e.event.end) : undefined })
      calSet({ sel: `${e.event.id}@${dayKey(day)}` })
    } else if ((e.kind === 'deadline' || e.kind === 'remind') && e.project && e.key) {
      const iso = move(e.at.toISOString())
      void setTicketWhen(e.project, e.key, e.kind === 'deadline' ? { deadline: iso } : { remind: iso }).catch((err) => S().toast((err as Error).message, 'warn'))
      S().toast(`${e.key} ${e.kind === 'deadline' ? 'deadline' : 'reminder'} → ${whenLabel(iso)}`, 'ok')
    }
  }

  const toggleProject = (slug: string): void => calSet({ hidden: st.hidden.includes(slug) ? st.hidden.filter((x) => x !== slug) : [...st.hidden, slug] })

  return (
    <>
      <PaneHeader
        title="Calendar"
        chip={`${thisWeek} in the next 7 days`}
        research={false}
        spec="P12"
        actions={
          <button className="btn pri" title={tooltip('calendar.new')} onClick={newFromBox}>
            + Event {!ctx.narrow && <Keys k="Ctrl+Alt+E" style={{ opacity: 0.7, transform: 'scale(.9)' }} />}
          </button>
        }
      />
      <div className="toolbar cal-toolbar" data-spec-id="P12.7">
        {formOpenNew ? (
          <span className="cal-quick-gone" />
        ) : (
        <input
          ref={box}
          className="fld cal-quick"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && text.trim()) {
              e.preventDefault()
              void quickAdd(text).then(() => setText(''))
            }
            if (e.key === 'Escape') (e.target as HTMLInputElement).blur()
          }}
          placeholder={ctx.narrow ? 'Add: lunch fri 1pm' : 'Add: “Lunch with Sam fri 1pm”, “Paper due 12 jan”, “Group meeting tue 10 for 2h”'}
        />
        )}
        {text.trim() && !formOpenNew && <QuickPreview text={text} />}
        <span className="spacer" />
        <button className="btn sm icon" title="Earlier ([) · or scroll" onClick={() => calSet({ offset: st.offset - (st.view === 'week' ? 7 : 1) })}>‹</button>
        <button className="btn sm" title="Back to today (T)" disabled={st.offset === 0} onClick={() => calSet({ offset: 0 })}>Today</button>
        <button className="btn sm icon" title="Later (]) · or scroll" onClick={() => calSet({ offset: st.offset + (st.view === 'week' ? 7 : 1) })}>›</button>
        {!ctx.tiny && <span className="cal-range">{r.label}</span>}
        <Seg options={['week', 'month', 'agenda'] as const} value={st.view} onChange={(v) => calSet({ view: v, offset: v === st.view ? st.offset : st.offset === 0 ? 0 : offsetFor(v, addDays(r.from, st.view === 'month' ? 7 : 0), now) })} labels={{ week: 'Week', month: 'Month', agenda: 'Agenda' }} titles={{ week: 'The next seven days (W)', month: 'A month (M)', agenda: 'Day by day (A)' }} />
        <button className={`btn sm${st.history ? ' on' : ''}`} title={`${tooltip('calendar.history')} · what got done, day by day`} onClick={() => run('calendar.history')}>
          <Icon name="ribbon" size={14} /> {!ctx.narrow && 'Done'}
        </button>
      </div>
      {data && data.projects.length > 1 && !ctx.tiny && (
        <div className="cal-filter" data-spec-id="P12.7">
          {[{ slug: '', name: 'No project' }, ...data.projects].map((p) => (
            <button key={p.slug} className={`cal-fchip${st.hidden.includes(p.slug) ? ' off' : ''}${p.slug === current ? ' cur' : ''}`} style={{ '--pc': colour(p.slug || undefined).accent } as CSSProperties} onClick={() => toggleProject(p.slug)} title={`${st.hidden.includes(p.slug) ? 'Show' : 'Hide'} ${p.name}${p.slug === current ? ' (the project you’re in)' : ''}`}>
              <i />{p.name}
            </button>
          ))}
        </div>
      )}
      <div className="pane-body cal-body" style={{ flexDirection: 'row' }}>
        {showMain && (
          <div className={`cal-main${st.history ? ' pushed' : ''}`} onWheel={wheel}>
            {/* P12.5 Done: the graph on top pushes the view down, whole (not squashed), until it's closed: a click on
                the view below, Esc, or Done again */}
            {data && st.history && <DoneGraph data={data} now={now} only={only} compact={ctx.width < 560} onDay={(d) => calSet({ offset: offsetFor(st.view, d, now) })} />}
            <div className="cal-view-wrap">
            {!data ? (
              <div className="muted" style={{ padding: 20 }}>Loading…</div>
            ) : st.view === 'agenda' ? (
              <div className="cal-ag-scroll">
                <Agenda data={data} from={st.offset === 0 ? new Date(now.getFullYear(), now.getMonth(), now.getDate()) : r.from} days={r.weeks * 7} now={now} history={st.history} only={only} sel={st.sel} onEntry={openEntry} onDay={onDay} onContext={onContext} />
              </div>
            ) : st.view === 'week' ? (
              <WeekView data={data} from={r.from} now={now} history={st.history} only={only} sel={st.sel} onDay={onDay} onEntry={openEntry} onMove={onMove} canDrag={(e) => e.kind !== 'done' && !e.doneTicket && !e.event?.repeat && !e.cont} onContext={onContext} />
            ) : (
              <WeeksGrid data={data} from={r.from} weeks={r.weeks} month={r.month} now={now} history={st.history} only={only} sel={st.sel} onDay={onDay} onEntry={openEntry} onMove={onMove} canDrag={(e) => e.kind !== 'done' && !e.doneTicket && !e.event?.repeat && !e.cont} max={ctx.width < 700 ? 3 : r.weeks > 5 ? 4 : 6} onContext={onContext} />
            )}
            {data && !data.events.length && !data.tickets.some((t) => t.deadline || t.remind) && !st.history && (
              <div className="cal-empty muted">
                Nothing on yet. Type in the box above (“Supervision tue 2pm”, “Abstract due fri”), click a day, or press <strong>Ctrl+Alt+E</strong> anywhere.
                Ticket deadlines and reminders from every project show up here by themselves.
              </div>
            )}
            {st.history && <div className="cal-shade" title="Back to the calendar (Esc)" onClick={(e) => { e.stopPropagation(); calSet({ history: false }) }} />}
            </div>
          </div>
        )}
        {panel && data && (
          <div className={`cal-side${side ? '' : ' full'}`} data-spec-id={st.form ? 'P12.4' : 'P12.6'}>
            <div className="td-head">
              <strong className="grow">{st.form ? (st.form.draft.id ? 'Event' : 'New event') : ticketSel?.kind === 'deadline' ? 'Ticket deadline' : ticketSel?.kind === 'remind' ? 'Ticket reminder' : 'Done'}</strong>
              <button className="btn sm ghost" onClick={() => calSet({ form: null, sel: null })} title="Close (Esc)">×</button>
            </div>
            <div className="td-scroll">
              {st.form ? (
                <EventForm
                  key={`${st.form.draft.id ?? 'new'}-${st.form.draft.start}`}
                  data={data}
                  initial={st.form.draft}
                  occurrence={st.form.occ ? new Date(st.form.occ) : undefined}
                  onSave={async (e) => {
                    const out = await saveEvent(e)
                    calSet({ form: null, sel: null })
                    S().toast(`${e.id ? 'Saved' : 'Added'}: ${out.title}`, 'ok')
                  }}
                  onDelete={st.form.draft.id ? async () => {
                    const t = st.form!.draft.title
                    await deleteEvent(st.form!.draft.id!)
                    calSet({ form: null, sel: null })
                    S().toast(`Deleted “${t}” (kept in calendar\\_trash)`, 'ok')
                  } : undefined}
                  onSkip={async (day) => {
                    const ev = st.form!.draft as CalEvent
                    await saveEvent({ ...ev, skip: [...(ev.skip ?? []), day] })
                    calSet({ form: null, sel: null })
                    S().toast(`Skipped ${whenLabel(new Date(day + 'T12:00').toISOString()).replace(/, .*$/, '')} only`, 'ok')
                  }}
                  onClose={() => calSet({ form: null, sel: null })}
                />
              ) : ticketSel ? (
                <TicketWhen
                  data={data}
                  entry={ticketSel}
                  onMove={(iso) => void setTicketWhen(ticketSel.project!, ticketSel.key!, ticketSel.kind === 'deadline' ? { deadline: iso } : { remind: iso }).then(() => calSet({ sel: `${ticketSel.project}|${ticketSel.key}|${ticketSel.kind === 'deadline' ? 'd' : 'r'}` })).catch((err) => S().toast((err as Error).message, 'warn'))}
                  onClear={() => void setTicketWhen(ticketSel.project!, ticketSel.key!, ticketSel.kind === 'deadline' ? { deadline: null } : { remind: null }).then(() => calSet({ sel: null }))}
                  onOpen={ticketSel.key ? () => void revealTicket(ticketSel.project!, ticketSel.key!) : undefined}
                  onClose={() => calSet({ sel: null })}
                />
              ) : null}
            </div>
          </div>
        )}
      </div>
      {binAt && (
        <div className="cal-bin" style={{ left: Math.min(binAt.x, window.innerWidth - 60), top: Math.min(binAt.y, window.innerHeight - 50) }} onPointerDown={(e) => e.stopPropagation()} data-spec-id="P12.1">
          <button title={binAt.e.kind === 'event' ? `Delete “${binAt.e.title}”` : `Remove the ${binAt.e.kind === 'deadline' ? 'deadline' : 'reminder'}`} aria-label="Delete" onClick={() => void binIt(binAt.e)}>
            <Icon name="bin" size={17} />
          </button>
        </div>
      )}
    </>
  )
}

function QuickPreview({ text }: { text: string }): ReactNode {
  const q = parseQuickAdd(text)
  const meta = EVENT_TYPE[q.type]
  return (
    <span className={`cal-qp${q.start ? '' : ' none'}`} title={q.start ? 'Enter adds it' : 'No time found: Enter opens the form'}>
      <Icon name={meta.icon as never} size={13} style={{ color: meta.colour }} />
      {q.start ? `${q.title || '…'} · ${q.allDay ? whenLabel(q.start.toISOString()).replace(/, \d+:\d+$/, '') : whenLabel(q.start.toISOString())}` : 'no time yet · Enter opens the form'}
    </span>
  )
}
