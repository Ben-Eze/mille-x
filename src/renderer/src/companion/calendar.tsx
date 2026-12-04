// P12 on the phone and iPad (D2.10): the same calendar as the laptop's, account-wide. The phone shows two weeks of
// days (dots in each project's colour) over a day-by-day list from today, with a box to type an event in; the iPad
// shows the laptop's weeks grid. Tap a day to add, an entry to change it; the done history (ribbon icon) on both.
// Changes queue like everything else (DS.2) and show at once.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { byDay, calEntries, dayKey, draftEvent, EVENT_TYPE, newEventId, parseQuickAdd, type CalData, type CalEntry, type CalEvent } from '@shared/calendar'
import { MONTHS, dayDiff, whenLabel } from '@shared/when'
import { Icon } from '@/components/iconSet'
import { Agenda, DoneRibbon, WeeksGrid, addDays, offsetFor, useColours, viewRange } from '@/components/calendar/CalParts'
import { EventForm, TicketWhen } from '@/components/calendar/EventForm'
import { send, useCmp } from './state'
import { Bar, Empty, I, Seg, Sheet, SyncDot, useWide } from './ui'
import './calendar.css'

/** The laptop's calendar with this device's queued changes on top. */
export function useCalData(): CalData | null {
  const cal = useCmp((s) => s.remote?.calendar)
  const outbox = useCmp((s) => s.outbox)
  return useMemo(() => {
    if (!cal) return null
    let events = cal.events
    let tickets = cal.tickets
    for (const op of outbox) {
      if (op.kind === 'event.save') {
        const old = events.find((e) => e.id === op.event.id)
        events = [...events.filter((e) => e.id !== op.event.id), { ...(old ?? { created: op.at }), ...op.event, updated: op.at } as CalEvent]
      }
      if (op.kind === 'event.delete') events = events.filter((e) => e.id !== op.event)
      if (op.kind === 'ticket.when') tickets = tickets.map((t) => (t.slug === op.slug && t.key === op.key ? { ...t, ...Object.fromEntries(Object.entries(op.patch).map(([k, v]) => [k, v ?? undefined])) } : t))
    }
    return { ...cal, events, tickets }
  }, [cal, outbox])
}

type Open = { kind: 'form'; draft: Partial<CalEvent>; occ?: Date } | { kind: 'ticket'; entry: CalEntry } | null

export function Calendar(): ReactNode {
  const data = useCalData()
  const say = useCmp((s) => s.say)
  const current = useCmp((s) => s.remote?.slug)
  const [ref, wide] = useWide(820)
  const [now, setNow] = useState(() => new Date())
  const [open, setOpen] = useState<Open>(null)
  const [history, setHistory] = useState(() => localStorage.getItem('millex.calHistory') === '1')
  const [view, setView] = useState<'weeks' | 'month' | 'agenda'>(() => (localStorage.getItem('millex.calView') as 'weeks' | null) ?? 'weeks')
  const [offset, setOffset] = useState(0)
  const [text, setText] = useState('')
  useEffect(() => {
    const i = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(i)
  }, [])
  const toggleHistory = (): void => {
    localStorage.setItem('millex.calHistory', history ? '0' : '1')
    setHistory(!history)
  }

  const save = (e: Partial<CalEvent>): void => {
    const id = e.id ?? newEventId()
    send({ kind: 'event.save', event: { ...e, id } })
    say(useCmp.getState().online ? (e.id ? 'Saved' : `Added: ${e.title}`) : 'Queued · goes to the laptop when it’s reachable')
    setOpen(null)
  }
  const quick = (): void => {
    const q = parseQuickAdd(text)
    if (!q.start || !q.title) {
      setOpen({ kind: 'form', draft: { title: text.trim(), type: q.type } })
      setText('')
      return
    }
    const e = { ...draftEvent(q), title: q.title }
    save(e)
    say(`Added ${EVENT_TYPE[e.type].label.toLowerCase()} · ${q.allDay ? whenLabel(e.start).replace(/, \d+:\d+$/, '') : whenLabel(e.start)}`)
    setText('')
  }
  const openEntry = (e: CalEntry): void => (e.kind === 'event' && e.event ? setOpen({ kind: 'form', draft: e.event, occ: e.at }) : setOpen({ kind: 'ticket', entry: e }))
  const onDay = (d: Date): void => setOpen({ kind: 'form', draft: draftEvent({ day: d }) })
  const soon = data ? calEntries(data, now, addDays(now, 7), { now }).filter((e) => !e.cont).length : 0

  return (
    <div className="c-view" ref={ref} data-spec-id="D2.10">
      <Bar
        pane="calendar"
        title="Calendar"
        sub={`${soon} in the next 7 days`}
        right={
          <>
            <SyncDot text={false} />
            <button className={`c-icon${history ? ' cal-on' : ''}`} onClick={toggleHistory} aria-label="What got done"><Icon name="ribbon" size={20} /></button>
            <button className="c-icon" onClick={() => setOpen({ kind: 'form', draft: {} })} aria-label="New event"><I n="plus" /></button>
          </>
        }
      />
      <div className="c-cal-add">
        <input className="c-fld" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && text.trim() && quick()} placeholder="Add: lunch with Sam fri 1pm" enterKeyHint="done" />
        {text.trim() && <QuickLine text={text} />}
      </div>
      {!data ? (
        <Empty>The calendar arrives with the next sync from the laptop.</Empty>
      ) : wide ? (
        <>
          <div className="c-cal-nav">
            <button className="c-icon sm" onClick={() => setOffset(offset - 1)} aria-label="Earlier"><I n="back" /></button>
            <button className="btn" disabled={offset === 0} onClick={() => setOffset(0)}>Today</button>
            <button className="c-icon sm" style={{ transform: 'scaleX(-1)' }} onClick={() => setOffset(offset + 1)} aria-label="Later"><I n="back" /></button>
            <strong className="grow">{viewRange(view, offset, now).label}</strong>
            <div style={{ width: 300 }}>
              <Seg options={['weeks', 'month', 'agenda'] as const} value={view} onChange={(v) => { localStorage.setItem('millex.calView', v); setOffset(0); setView(v) }} labels={{ weeks: 'Weeks', month: 'Month', agenda: 'Agenda' }} />
            </div>
          </div>
          {history && <DoneRibbon data={data} weeks={26} now={now} onDay={(d) => setOffset(offsetFor(view, d, now))} />}
          {view === 'agenda' ? (
            <div className="c-scroll">
              <Agenda data={data} from={offset === 0 ? new Date(now.getFullYear(), now.getMonth(), now.getDate()) : viewRange(view, offset, now).from} days={56} now={now} history={history} onEntry={openEntry} onDay={onDay} />
            </div>
          ) : (
            <div className="c-cal-grid">
              <WeeksGrid data={data} {...(({ from, weeks, month }) => ({ from, weeks, month }))(viewRange(view, offset, now))} now={now} history={history} onDay={onDay} onEntry={openEntry} max={view === 'month' ? 4 : 6} />
            </div>
          )}
        </>
      ) : (
        <PhoneCal data={data} now={now} history={history} onEntry={openEntry} onDay={onDay} />
      )}
      {open?.kind === 'form' && data && (
        <Sheet tall title={open.draft.id ? 'Event' : 'New event'} onClose={() => setOpen(null)}>
          <EventForm
            touch
            data={data}
            initial={open.draft}
            occurrence={open.occ}
            defaultProject={undefined}
            onSave={save}
            onDelete={open.draft.id ? () => { send({ kind: 'event.delete', event: open.draft.id! }); say('Deleted'); setOpen(null) } : undefined}
            onSkip={(day) => save({ ...(open.draft as CalEvent), skip: [...(open.draft.skip ?? []), day] })}
            onClose={() => setOpen(null)}
          />
        </Sheet>
      )}
      {open?.kind === 'ticket' && data && (
        <Sheet title={open.entry.kind === 'deadline' ? 'Deadline' : open.entry.kind === 'remind' ? 'Reminder' : 'Done'} onClose={() => setOpen(null)}>
          <TicketWhen
            touch
            data={data}
            entry={open.entry}
            onMove={(iso) => {
              const e = open.entry
              send({ kind: 'ticket.when', slug: e.project!, key: e.key!, patch: e.kind === 'deadline' ? { deadline: iso } : { remind: iso } })
              say(`${e.key} → ${whenLabel(iso)}`)
              setOpen(null)
            }}
            onClear={() => {
              const e = open.entry
              send({ kind: 'ticket.when', slug: e.project!, key: e.key!, patch: e.kind === 'deadline' ? { deadline: null } : { remind: null } })
              setOpen(null)
            }}
            onClose={() => setOpen(null)}
          />
          {open.entry.project && open.entry.project !== current && <span className="muted" style={{ fontSize: 12 }}>This ticket is in another project: switch to it on the laptop to see it on the board.</span>}
        </Sheet>
      )}
    </div>
  )
}

function QuickLine({ text }: { text: string }): ReactNode {
  const q = parseQuickAdd(text)
  const meta = EVENT_TYPE[q.type]
  return (
    <div className="c-cal-quick" style={{ color: q.start ? 'var(--accent)' : 'var(--muted)' }}>
      <Icon name={meta.icon as never} size={14} style={{ color: meta.colour }} />
      {q.start ? `${q.title || '…'} · ${q.allDay ? whenLabel(q.start.toISOString()).replace(/, \d+:\d+$/, '') : whenLabel(q.start.toISOString())} · tap Done to add` : 'No time yet: Done opens the form'}
    </div>
  )
}

/** Phone: a two-week strip (‹ › by a week), dots for what's on each day; tapping a day scrolls the list to it. */
function PhoneCal({ data, now, history, onEntry, onDay }: { data: CalData; now: Date; history: boolean; onEntry: (e: CalEntry) => void; onDay: (d: Date) => void }): ReactNode {
  const colour = useColours(data)
  const [week, setWeek] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const from = viewRange('weeks', week, now).from
  const days = useMemo(() => byDay(calEntries(data, from, addDays(from, 14), { now })), [data, from.getTime(), Math.floor(now.getTime() / 60_000)])
  const agendaFrom = week <= 0 ? new Date(now.getFullYear(), now.getMonth(), now.getDate()) : from
  const jump = (d: Date): void => {
    const el = list.current?.querySelector<HTMLElement>(`[data-day="${dayKey(d)}"]`)
    if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' })
    else onDay(d) // nothing on that day: add something
  }
  const last = addDays(from, 13)
  return (
    <>
      <div className="c-cal-strip">
        <div className="c-cal-strip-head">
          <button className="c-icon sm" onClick={() => setWeek(week - 1)} aria-label="Earlier"><I n="back" s={18} /></button>
          <span className="grow" style={{ textAlign: 'center' }}>{week === 0 ? 'This week and next' : `${from.getDate()} ${MONTHS[from.getMonth()]} – ${last.getDate()} ${MONTHS[last.getMonth()]}`}</span>
          {week !== 0 && <button className="btn" style={{ minHeight: 30, padding: '4px 10px' }} onClick={() => setWeek(0)}>Today</button>}
          <button className="c-icon sm" style={{ transform: 'scaleX(-1)' }} onClick={() => setWeek(week + 1)} aria-label="Later"><I n="back" s={18} /></button>
        </div>
        <div className="c-cal-days">
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((x, i) => <span key={i} className="c-cal-wd">{x}</span>)}
          {Array.from({ length: 14 }, (_, i) => {
            const d = addDays(from, i)
            const es = (days.get(dayKey(d)) ?? []).filter((e) => e.kind !== 'done')
            const n = dayDiff(d, now)
            const late = es.some((e) => e.overdue)
            return (
              <button key={i} className={`c-cal-day${n === 0 ? ' today' : ''}${n < 0 ? ' past' : ''}${d.getDay() % 6 === 0 ? ' wkend' : ''}`} onClick={() => jump(d)}>
                <span>{d.getDate() === 1 ? MONTHS[d.getMonth()] : d.getDate()}</span>
                <span className="c-cal-dots">
                  {es.slice(0, 4).map((e) => <i key={e.id} style={{ '--pc': e.kind === 'deadline' ? '#FF8A8A' : colour(e.project).accent } as CSSProperties} className={e.allDay ? 'bar' : ''} />)}
                  {es.length > 4 && <b>+</b>}
                </span>
                {late && <span className="c-cal-late" />}
              </button>
            )
          })}
        </div>
      </div>
      <div className="c-scroll" ref={list}>
        {history && <DoneRibbon data={data} weeks={15} now={now} compact onDay={jump} />}
        <Agenda data={data} from={agendaFrom} days={60} now={now} history={history} onEntry={onEntry} onDay={onDay} />
      </div>
    </>
  )
}
