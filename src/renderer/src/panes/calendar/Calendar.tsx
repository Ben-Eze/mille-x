// P12 · Calendar pane (Alt+-): one calendar for the whole account. Events (typed or picked), every project's ticket
// deadlines and reminders, and (H) the history of what got done. Weeks view first: this week and the next four, as
// that's where nearly everything is; Month and Agenda for the rest. Click a day to add, an entry to change it, drag
// an entry to another day to move it. Type "Lunch with Sam fri 1pm" in the box and Enter adds it straight away.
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
import { Agenda, DoneRibbon, WeeksGrid, addDays, offsetFor, useColours, viewRange } from '@/components/calendar/CalParts'
import { EventForm, TicketWhen } from '@/components/calendar/EventForm'
import './calendar-pane.css'

type St = PaneStates['calendar']
const S = useStore.getState
export const calSet = (patch: Partial<St>): void => {
  S().setPane('calendar', patch)
  const c = S().panes.calendar
  localStorage.setItem('millex.calendar', JSON.stringify({ view: c.view, history: c.history, hidden: c.hidden }))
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
  calSet({ offset: offsetFor(S().panes.calendar.view, new Date(e.start), new Date()), sel: `${e.id}@${dayKey(new Date(e.start))}` })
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
  const thisWeek = data ? calEntries(data, addDays(now, 0), addDays(now, 7), { now, only }).filter((e) => e.kind !== 'done').length : 0
  const side = ctx.width >= 900
  const panel = st.form || selEntry
  const showMain = side || !panel
  const ribbonWeeks = ctx.width >= 1100 ? 26 : ctx.width >= 700 ? 20 : 14

  // Esc closes the panel when nothing else is open
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const s = S()
      if (e.key !== 'Escape' || s.overlay || s.layout.focus.active !== 'calendar') return
      if (!s.panes.calendar.form && !s.panes.calendar.sel) return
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
          <button className="btn pri" title={tooltip('calendar.new')} onClick={() => run('calendar.new')}>
            + Event {!ctx.narrow && <Keys k="Ctrl+Alt+E" style={{ opacity: 0.7, transform: 'scale(.9)' }} />}
          </button>
        }
      />
      <div className="toolbar cal-toolbar" data-spec-id="P12.7">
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
        {text.trim() && <QuickPreview text={text} />}
        <span className="spacer" />
        <button className="btn sm icon" title="Earlier ([)" onClick={() => calSet({ offset: st.offset - 1 })}>‹</button>
        <button className="btn sm" title="Back to today (T)" disabled={st.offset === 0} onClick={() => calSet({ offset: 0 })}>Today</button>
        <button className="btn sm icon" title="Later (])" onClick={() => calSet({ offset: st.offset + 1 })}>›</button>
        {!ctx.tiny && <span className="cal-range">{r.label}</span>}
        <Seg options={['weeks', 'month', 'agenda'] as const} value={st.view} onChange={(v) => calSet({ view: v, offset: v === st.view ? st.offset : offsetFor(v, addDays(r.from, st.view === 'month' ? 7 : 0), now) })} labels={{ weeks: 'Weeks', month: 'Month', agenda: 'Agenda' }} titles={{ weeks: 'This week and the next four (W)', month: 'A month (M)', agenda: 'Day by day (A)' }} />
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
          <div className="cal-main">
            {data && st.history && <DoneRibbon data={data} weeks={ribbonWeeks} now={now} only={only} onDay={(d) => calSet({ offset: offsetFor(st.view, d, now) })} />}
            {!data ? (
              <div className="muted" style={{ padding: 20 }}>Loading…</div>
            ) : st.view === 'agenda' ? (
              <div className="cal-ag-scroll">
                <Agenda data={data} from={st.offset === 0 ? new Date(now.getFullYear(), now.getMonth(), now.getDate()) : r.from} days={r.weeks * 7} now={now} history={st.history} only={only} sel={st.sel} onEntry={openEntry} onDay={onDay} />
              </div>
            ) : (
              <WeeksGrid data={data} from={r.from} weeks={r.weeks} month={r.month} now={now} history={st.history} only={only} sel={st.sel} onDay={onDay} onEntry={openEntry} onMove={onMove} canDrag={(e) => e.kind !== 'done' && !e.doneTicket && !e.event?.repeat && !e.cont} max={ctx.width < 700 ? 3 : r.weeks > 5 ? 4 : 6} />
            )}
            {data && !data.events.length && !data.tickets.some((t) => t.deadline || t.remind) && !st.history && (
              <div className="cal-empty muted">
                Nothing on yet. Type in the box above (“Supervision tue 2pm”, “Abstract due fri”), click a day, or press <strong>Ctrl+Alt+E</strong> anywhere.
                Ticket deadlines and reminders from every project show up here by themselves.
              </div>
            )}
          </div>
        )}
        {panel && data && (
          <div className={`cal-side${side ? '' : ' full'}`} data-spec-id={st.form ? 'P12.4' : 'P12.6'}>
            <div className="td-head">
              <strong className="grow">{st.form ? (st.form.draft.id ? 'Event' : 'New event') : selEntry?.kind === 'deadline' ? 'Ticket deadline' : selEntry?.kind === 'remind' ? 'Ticket reminder' : 'Done'}</strong>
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
              ) : selEntry ? (
                <TicketWhen
                  data={data}
                  entry={selEntry}
                  onMove={(iso) => void setTicketWhen(selEntry.project!, selEntry.key!, selEntry.kind === 'deadline' ? { deadline: iso } : { remind: iso }).then(() => calSet({ sel: `${selEntry.project}|${selEntry.key}|${selEntry.kind === 'deadline' ? 'd' : 'r'}` })).catch((err) => S().toast((err as Error).message, 'warn'))}
                  onClear={() => void setTicketWhen(selEntry.project!, selEntry.key!, selEntry.kind === 'deadline' ? { deadline: null } : { remind: null }).then(() => calSet({ sel: null }))}
                  onOpen={() => void revealTicket(selEntry.project!, selEntry.key!)}
                  onClose={() => calSet({ sel: null })}
                />
              ) : null}
            </div>
          </div>
        )}
      </div>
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
