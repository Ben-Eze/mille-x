// P12.4 · Adding or changing an event, the same on the laptop, the phone and the iPad. Made for the next few weeks:
// type it ("Lunch with Sam fri 1pm") and the day, time, length and type follow; or pick a type, a day from three
// weeks of days (‹ › for later), a time (all day, a part of the day, or a common hour) and a length. Anything else:
// type the date, time and length in their boxes. Optional: reminder, repeat, project, notes.
// P12.6 · A ticket's date on the calendar: move it a day or a week, or open the ticket.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Icon, type IconName } from '@/components/iconSet'
import { dayKey, draftEvent, EVENT_TYPE, EVENT_TYPES, parseQuickAdd, REMIND_CHOICES, REPEAT_LABEL, REPEATS, startOfDay, type CalData, type CalEntry, type CalEvent, type EventType, type Repeat } from '@shared/calendar'
import { MONTHS, clock, dayDiff, whenLabel, weekGrid } from '@shared/when'
import { relTime } from '@shared/tickets'
import { addDays, projectName, useColours } from './CalParts'
import '../when.css'
import { useEnterSubmit } from '@/components/enterSubmits'

/** Parts of the day: a start and a length together */
const PARTS: { label: string; h: number; minutes: number }[] = [
  { label: 'Morning', h: 8, minutes: 4 * 60 },
  { label: 'Afternoon', h: 12, minutes: 5 * 60 },
  { label: 'Evening', h: 17, minutes: 4 * 60 },
  { label: 'Night', h: 21, minutes: 3 * 60 }
]
const TIMES: number[] = [9, 12, 14, 17, 20]
const LENGTHS: [number, string][] = [[0, 'none'], [15, '15 min'], [30, '30 min'], [45, '45 min'], [60, '1 h'], [90, '1½ h'], [120, '2 h'], [180, '3 h']]
const SPANS = [1, 2, 3, 4, 5, 7]
const WEEKS = 3

export interface EventFormProps {
  data: CalData
  /** an event to change (with `id`), or a draft for a new one */
  initial: Partial<CalEvent>
  /** the occurrence that was opened, for "Skip this one" on a repeat */
  occurrence?: Date
  /** the project new events start in (the one you're in) */
  defaultProject?: string
  onSave: (e: Partial<CalEvent>) => void
  onDelete?: () => void
  onSkip?: (day: string) => void
  onClose: () => void
  /** bigger targets (phone, iPad) */
  touch?: boolean
}

export function EventForm({ data, initial, occurrence, defaultProject, onSave, onDelete, onSkip, onClose, touch }: EventFormProps): ReactNode {
  const isNew = !initial.id
  const now = new Date()
  const colour = useColours(data)
  const [title, setTitle] = useState(initial.title ?? '')
  const [type, setType] = useState<EventType>(initial.type ?? 'other')
  const [start, setStart] = useState(() => new Date(initial.start ?? draftEvent({}, now).start))
  const [allDay, setAllDay] = useState(!!initial.allDay)
  const len0 = initial.end ? Math.round((Date.parse(initial.end) - Date.parse(initial.start ?? '')) / 60_000) : 0
  const [minutes, setMinutes] = useState(initial.allDay ? 0 : isNew && !initial.end ? EVENT_TYPE[initial.type ?? 'other'].minutes : len0)
  const [span, setSpan] = useState(initial.allDay ? Math.max(1, Math.round(len0 / 1440) + 1) : 1)
  const [remind, setRemind] = useState<number | null>(initial.remind ?? (isNew && !initial.start ? EVENT_TYPE[initial.type ?? 'other'].lead : null))
  const [repeat, setRepeat] = useState<Repeat | ''>(initial.repeat ?? '')
  const [until, setUntil] = useState(initial.until ? dayKey(new Date(initial.until)) : '')
  const [project, setProject] = useState(initial.project ?? (isNew ? defaultProject ?? '' : ''))
  const [notes, setNotes] = useState(initial.notes ?? '')
  const [weeksFrom, setWeeksFrom] = useState(() => Math.max(0, Math.floor((dayDiff(start, now) + ((now.getDay() + 6) % 7)) / 7 / WEEKS) * WEEKS))
  // What you set by hand stays; the rest follows what's typed and the type
  const touched = useRef({ type: !!initial.type && !isNew, when: !isNew || !!initial.start, remind: !isNew, length: !isNew })
  const titleRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (isNew && !touch) titleRef.current?.focus()
  }, [])

  // P12.4 typed times: "Lunch with Sam fri 1pm" → title, day, time and type
  const parsed = useMemo(() => (isNew && title.trim() ? parseQuickAdd(title, now) : null), [title])
  const typed = parsed?.start ? parsed : null
  useEffect(() => {
    if (!parsed) return
    if (!touched.current.type && parsed.type !== 'other') pickType(parsed.type, false)
  }, [parsed?.type])

  function pickType(t: EventType, byHand = true): void {
    setType(t)
    if (byHand) touched.current.type = true
    const meta = EVENT_TYPE[t]
    if (!touched.current.remind) setRemind(meta.lead)
    if (!touched.current.length) setMinutes(meta.minutes)
    if (!touched.current.when && !!meta.allDay !== allDay) setAllDay(!!meta.allDay)
  }

  const pickDay = (d: Date): void => {
    touched.current.when = true
    setStart(new Date(d.getFullYear(), d.getMonth(), d.getDate(), start.getHours(), start.getMinutes()))
  }
  const pickTime = (h: number, m: number): void => {
    touched.current.when = true
    setAllDay(false)
    setStart(new Date(start.getFullYear(), start.getMonth(), start.getDate(), h, m))
  }

  /** What Save writes: what's typed wins where nothing was picked by hand. */
  function result(): Partial<CalEvent> {
    let s = start
    let ad = allDay
    let len = minutes
    let name = title.trim()
    if (typed && !touched.current.when) {
      s = typed.start!
      ad = typed.allDay
      if (typed.minutes !== undefined && !touched.current.length) len = typed.minutes
      name = typed.title || name
    }
    const st = ad ? startOfDay(s) : s
    return {
      ...(initial.id ? { id: initial.id } : {}),
      title: name || EVENT_TYPE[type].label,
      type,
      start: st.toISOString(),
      end: ad ? (span > 1 ? addDays(st, span - 1).toISOString() : undefined) : len > 0 ? new Date(st.getTime() + len * 60_000).toISOString() : undefined,
      allDay: ad || undefined,
      remind: remind ?? undefined,
      repeat: repeat || undefined,
      until: repeat && until ? new Date(until + 'T00:00').toISOString() : undefined,
      skip: repeat ? initial.skip : undefined,
      project: project || undefined,
      notes: notes.trim() || undefined
    }
  }
  const save = (): void => onSave(result())
  const enter = useEnterSubmit(save) // Enter anywhere in the form saves (not in its notes)
  const shown = typed && !touched.current.when ? typed.start! : start
  const shownAllDay = typed && !touched.current.when ? typed.allDay : allDay
  const grid = weekGrid(weeksFrom, WEEKS, now)
  const first = grid[0][0]
  const last = grid[WEEKS - 1][6]

  return (
    <div className={`cal-form${touch ? ' touch' : ''}`} data-spec-id="P12.4" onKeyDown={(e) => (e.key === 'Enter' && (e.ctrlKey || e.metaKey) ? (e.preventDefault(), save()) : e.key === 'Escape' && !touch ? (e.stopPropagation(), onClose()) : enter(e))}>
      <input
        ref={titleRef}
        className={touch ? 'c-fld' : 'fld cal-title'}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder={isNew ? 'What, and when: “Lunch with Sam fri 1pm”' : 'Title'}
      />
      {typed && !touched.current.when && (
        <div className="cal-typed">
          → {typed.title ? <strong>{typed.title}</strong> : null} · {typed.allDay ? whenLabel(typed.start!.toISOString(), now).replace(/, \d+:\d+$/, '') : whenLabel(typed.start!.toISOString(), now)}
          {typed.minutes ? ` · ${LENGTHS.find((l) => l[0] === typed.minutes)?.[1] ?? `${typed.minutes} min`}` : ''}
          {!touch && <span className="muted"> · Enter saves</span>}
        </div>
      )}

      <div className="cal-types">
        {EVENT_TYPES.map((t) => (
          <button key={t.id} type="button" className={`cal-type${type === t.id ? ' on' : ''}`} style={{ '--tc': t.colour } as CSSProperties} onClick={() => pickType(t.id)} title={t.label}>
            <Icon name={t.icon as IconName} size={touch ? 20 : 16} />
            <span>{t.label.split(' / ')[0]}</span>
          </button>
        ))}
      </div>

      <div className="cal-when">
        <div className="cal-sec-head">
          <strong>{shownAllDay ? whenLabel(shown.toISOString(), now).replace(/, \d+:\d+$/, '') : whenLabel(shown.toISOString(), now)}</strong>
          <span className="muted">{dayDiff(shown, now) >= 0 ? relTime(shown.toISOString()) : 'in the past'}</span>
          <span className="grow" />
          <button type="button" className="when-nav" disabled={weeksFrom <= -WEEKS * 4} onClick={() => setWeeksFrom(weeksFrom - WEEKS)} title="Earlier">‹</button>
          <span className="muted cal-span">{first.getMonth() === last.getMonth() ? MONTHS[first.getMonth()] : `${MONTHS[first.getMonth()]} – ${MONTHS[last.getMonth()]}`}</span>
          <button type="button" className="when-nav" onClick={() => setWeeksFrom(weeksFrom + WEEKS)} title="Later">›</button>
        </div>
        <div className="when-grid">
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((x, i) => <span key={i} className="when-wd">{x}</span>)}
          {grid.flat().map((d) => {
            const n = dayDiff(d, now)
            const sel = dayKey(d) === dayKey(shown)
            const busy = busyDays(data, d)
            return (
              <button key={d.toISOString()} type="button" className={['when-day', n < 0 ? 'past cal-past' : '', n === 0 ? 'today' : '', d.getDay() % 6 === 0 ? 'wkend' : '', sel ? 'sel' : ''].filter(Boolean).join(' ')} onClick={() => pickDay(d)}>
                {d.getDate() === 1 ? <><small>{MONTHS[d.getMonth()]}</small>1</> : n === 0 ? <><small>today</small>{d.getDate()}</> : d.getDate()}
                {busy > 0 && <i className="cal-busy" style={{ width: Math.min(18, 4 + busy * 4) }} />}
              </button>
            )
          })}
        </div>
        <div className="when-times">
          <button type="button" className={`when-chip${shownAllDay ? ' on' : ''}`} onClick={() => { touched.current.when = true; setStart(shown); setAllDay(!shownAllDay) }}>All day</button>
          {PARTS.map((p) => (
            <button
              key={p.label}
              type="button"
              className={`when-chip${!shownAllDay && shown.getHours() === p.h && shown.getMinutes() === 0 && minutes === p.minutes ? ' on' : ''}`}
              title={`${clock(new Date(2000, 0, 1, p.h))}–${clock(new Date(2000, 0, 1, p.h + p.minutes / 60))}`}
              onClick={() => { setStart(shown); pickTime(p.h, 0); touched.current.length = true; setMinutes(p.minutes) }}
            >
              {p.label}
            </button>
          ))}
          {TIMES.map((h) => (
            <button key={h} type="button" className={`when-chip${!shownAllDay && shown.getHours() === h && shown.getMinutes() === 0 && !PARTS.some((p) => p.h === h && p.minutes === minutes) ? ' on' : ''}`} onClick={() => { setStart(shown); pickTime(h, 0) }}>{clock(new Date(2000, 0, 1, h, 0))}</button>
          ))}
        </div>
        {!shownAllDay ? (
          <div className="when-times">
            <span className="cal-lbl">Length</span>
            {LENGTHS.map(([m, l]) => <button key={m} type="button" className={`when-chip${minutes === m ? ' on' : ''}`} onClick={() => { touched.current.length = true; setMinutes(m) }}>{l}</button>)}
          </div>
        ) : (
          <div className="when-times">
            <span className="cal-lbl">Days</span>
            {SPANS.map((n) => <button key={n} type="button" className={`when-chip${span === n ? ' on' : ''}`} onClick={() => setSpan(n)}>{n === 1 ? 'one day' : `${n} days`}</button>)}
          </div>
        )}
        {/* anything the presets don't cover: type it */}
        <div className="cal-exact">
          <label title="Date">
            <Icon name="calendar" size={13} />
            <input type="date" className={touch ? 'c-fld' : 'fld'} value={dayKey(shown)} onChange={(e) => e.target.value && pickDay(new Date(e.target.value + 'T12:00'))} />
          </label>
          {!shownAllDay && (
            <label title="Start time">
              <Icon name="clock" size={13} />
              <TimeField value={shown} onTime={(h, m) => { setStart(shown); pickTime(h, m) }} touch={touch} />
            </label>
          )}
          <label title={shownAllDay ? 'Days' : 'Length: 45, 1h, 1h30, 2.5h'}>
            <Icon name="hourglass" size={13} />
            {shownAllDay ? (
              <input type="number" min={1} max={60} className={`fld cal-num${touch ? ' touch' : ''}`} value={span} onChange={(e) => setSpan(Math.max(1, Math.min(60, Math.round(Number(e.target.value) || 1))))} />
            ) : (
              <LengthField value={minutes} onLength={(m) => { touched.current.length = true; setMinutes(m) }} touch={touch} />
            )}
          </label>
          {!shownAllDay && minutes > 0 && <span className="muted cal-ends">→ {clock(new Date(shown.getTime() + minutes * 60_000))}</span>}
        </div>
      </div>

      <div className="when-times">
        <span className="cal-lbl">Remind</span>
        {REMIND_CHOICES.filter((c) => !shownAllDay || c.allDay).map((c) => (
          <button key={String(c.minutes)} type="button" className={`when-chip${remind === c.minutes ? ' on' : ''}`} onClick={() => { touched.current.remind = true; setRemind(c.minutes) }}>{shownAllDay ? c.allDay : c.label}</button>
        ))}
      </div>

      <div className="when-times">
        <span className="cal-lbl">Repeat</span>
        <button type="button" className={`when-chip${!repeat ? ' on' : ''}`} onClick={() => setRepeat('')}>Once</button>
        {REPEATS.map((r) => <button key={r} type="button" className={`when-chip${repeat === r ? ' on' : ''}`} onClick={() => setRepeat(r)}>{REPEAT_LABEL[r].replace('Every ', '')}</button>)}
        {repeat && (
          <label className="cal-until">
            until <input type="date" className={touch ? 'c-fld' : 'fld'} value={until} min={dayKey(shown)} onChange={(e) => setUntil(e.target.value)} />
          </label>
        )}
      </div>

      <div className="when-times">
        <span className="cal-lbl">Project</span>
        <button type="button" className={`when-chip${!project ? ' on' : ''}`} onClick={() => setProject('')} title="Account-wide: no project">None</button>
        {data.projects.map((p) => (
          <button key={p.slug} type="button" className={`when-chip cal-proj${project === p.slug ? ' on' : ''}`} style={{ '--pc': colour(p.slug).accent } as CSSProperties} onClick={() => setProject(p.slug)}>
            <i />{p.name}
          </button>
        ))}
      </div>

      <textarea className={touch ? 'c-fld' : 'fld cal-notes'} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes (where, a link, what to bring)" rows={touch ? 3 : 2} />

      <div className="cal-form-foot">
        {onDelete && (
          <button type="button" className="btn ghost cal-del" onClick={onDelete} aria-label={initial.repeat ? 'Delete every repeat' : 'Delete'} title={initial.repeat ? 'Delete (every repeat)' : 'Delete'}>
            <Icon name="bin" size={16} />
          </button>
        )}
        {onSkip && initial.repeat && occurrence && <button type="button" className="btn ghost" onClick={() => onSkip(dayKey(occurrence))} title="Take just this one out of the repeat">Skip this one</button>}
        <span className="grow" />
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="button" className="btn pri" onClick={save}>{isNew ? 'Add' : 'Save'} {!touch && <span className="mono" style={{ fontSize: 10, opacity: 0.7 }}>{isNew ? '↵' : 'Ctrl+↵'}</span>}</button>
      </div>
    </div>
  )
}

/** How much is on a day already (a small bar under it in the picker, so free days stand out). */
function busyDays(data: CalData, d: Date): number {
  const k = dayKey(d)
  let n = 0
  for (const e of data.events) if (!e.repeat && dayKey(new Date(e.start)) === k) n++
  for (const t of data.tickets) if (t.status !== 'done' && t.deadline && dayKey(new Date(t.deadline)) === k) n++
  return n
}

/** "45" (minutes), "1h", "1h30", "1:30", "2.5h", "90m" → minutes; null when it can't be read. */
export function parseLength(s: string): number | null {
  const t = s.trim().toLowerCase().replace(/\s+/g, '')
  if (!t) return null
  let m = t.match(/^(\d{1,2}):(\d{2})$/)
  if (m) return Number(m[1]) * 60 + Number(m[2])
  m = t.match(/^(\d+(?:\.\d+)?)(?:h|hr|hrs|hours?)(\d{1,2})?(?:m|min|mins)?$/)
  if (m) return Math.round(Number(m[1]) * 60 + Number(m[2] ?? 0))
  m = t.match(/^(\d+)(?:m|min|mins|minutes?)?$/)
  if (m) return Number(m[1])
  return null
}
export const lengthLabel = (m: number): string => (m <= 0 ? '' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60}` : ''}`)

function LengthField({ value, onLength, touch }: { value: number; onLength: (m: number) => void; touch?: boolean }): ReactNode {
  const [v, setV] = useState(lengthLabel(value))
  useEffect(() => setV(lengthLabel(value)), [value])
  const commit = (): void => {
    const m = parseLength(v)
    if (m !== null && m <= 24 * 60) onLength(m)
    else setV(lengthLabel(value))
  }
  return (
    <input
      className={`fld when-time cal-len${touch ? ' touch' : ''}`}
      value={v}
      placeholder="1h 30"
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit() // and the form saves (useEnterSubmit, after this commits)
      }}
    />
  )
}

function TimeField({ value, onTime, touch }: { value: Date | null; onTime: (h: number, m: number) => void; touch?: boolean }): ReactNode {
  const [v, setV] = useState(value ? clock(value) : '')
  useEffect(() => setV(value ? clock(value) : ''), [value?.getTime()])
  const commit = (): void => {
    const m = v.trim().match(/^(\d{1,2})(?:[:.h]?(\d{2}))?\s*(am|pm)?$/i)
    if (!m) return
    let h = Number(m[1])
    const min = Number(m[2] ?? 0)
    if (m[3]?.toLowerCase() === 'pm' && h < 12) h += 12
    if (m[3]?.toLowerCase() === 'am' && h === 12) h = 0
    if (h < 24 && min < 60) onTime(h, min)
  }
  return (
    <input
      className={`fld when-time${touch ? ' touch' : ''}`}
      inputMode="numeric"
      value={v}
      placeholder="hh:mm"
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit() // and the form saves (useEnterSubmit, after this commits)
      }}
    />
  )
}

// ------------------------------------------------------------------------------------------------ P12.6 tickets

/** A ticket's deadline or reminder, opened from the calendar: when, which project, move it, open the ticket. */
export function TicketWhen({ data, entry, onMove, onClear, onOpen, onClose, touch }: { data: CalData; entry: CalEntry; onMove: (iso: string) => void; onClear: () => void; onOpen?: () => void; onClose: () => void; touch?: boolean }): ReactNode {
  const colour = useColours(data)
  const now = new Date()
  const at = entry.at
  const what = entry.kind === 'deadline' ? 'Deadline' : entry.kind === 'remind' ? 'Reminder' : 'Done'
  const shift = (days: number): string => new Date(at.getFullYear(), at.getMonth(), at.getDate() + days, at.getHours(), at.getMinutes()).toISOString()
  // "Tomorrow" keeps the time of day; a time already gone today → from now
  const base = at.getTime() < now.getTime() ? now : at
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, at.getHours(), at.getMinutes()).toISOString()
  const pc = colour(entry.project)
  return (
    <div className={`cal-tw${touch ? ' touch' : ''}`} data-spec-id="P12.6">
      <div className="row-flex" style={{ gap: 8 }}>
        <span className="cal-proj-dot" style={{ background: pc.accent }} />
        <span className="muted">{projectName(data, entry.project)}</span>
        <span className="mono muted">{entry.key}</span>
      </div>
      <strong className="cal-tw-title">{entry.title}</strong>
      <div className={`cal-tw-when ${entry.kind}${entry.overdue ? ' overdue' : ''}`}>
        <Icon name={entry.kind === 'deadline' ? 'flag' : entry.kind === 'remind' ? 'bell' : 'review'} size={15} />
        <span>{what} · {whenLabel(at.toISOString(), now)}</span>
        <span className="muted">{entry.overdue ? `overdue · ${relTime(at.toISOString())}` : relTime(at.toISOString())}</span>
      </div>
      {entry.kind !== 'done' && !entry.doneTicket && (
        <div className="when-times">
          <span className="cal-lbl">Move</span>
          <button type="button" className="when-chip" onClick={() => onMove(shift(1))}>+1 day</button>
          <button type="button" className="when-chip" onClick={() => onMove(shift(7))}>+1 week</button>
          {dayDiff(base, now) !== 1 && <button type="button" className="when-chip" onClick={() => onMove(tomorrow)}>Tomorrow</button>}
          {dayDiff(at, now) > 1 && <button type="button" className="when-chip" onClick={() => onMove(shift(-1))}>−1 day</button>}
          <button type="button" className="when-chip" onClick={onClear}>Remove {entry.kind === 'deadline' ? 'deadline' : 'reminder'}</button>
        </div>
      )}
      {!touch && entry.kind !== 'done' && <span className="muted" style={{ fontSize: 11.5 }}>Or drag it to another day.</span>}
      <div className="cal-form-foot">
        <span className="grow" />
        <button type="button" className="btn" onClick={onClose}>Close</button>
        {onOpen && <button type="button" className="btn pri" onClick={onOpen}>Open the ticket</button>}
      </div>
    </div>
  )
}
