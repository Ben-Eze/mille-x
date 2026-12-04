// DS.9 · The Home Screen widget (iPad / iPhone, through the free Scriptable app): what's most pressing, at a glance.
// PWAs can't have iOS widgets, so a small Scriptable script (served by the laptop, /api/widget.js) fetches
// /api/widget and draws it. Pure functions here: main builds the list, the unit tests check the order.
//
// The list is made of generic items (kind 'ticket' today), so calendar events can join the same two sections later
// without changing the script: it only draws title, label, colour and link.
import { relTime, STATUS_COLOUR, ticketAlert, type Ticket } from './tickets'
import { byDay, calEntries, dayKey, fromDayKey, startOfDay, type CalData } from './calendar'
import { clock, dayLabel } from './when'
import { NO_PROJECT, projectColour } from './projectColours'

export type WidgetWhy = 'overdue' | 'reminder' | 'due' | 'doing' | 'high' | 'todo' | 'deadline' | 'remind'

export interface WidgetItem {
  kind: 'ticket'
  /** ticket key (or, later, an event id) */
  id: string
  title: string
  /** project name, when more than one project has something here */
  project?: string
  slug: string
  why: WidgetWhy
  /** "overdue 2 days", "due in 3 h", "reminder", "doing" */
  label: string
  /** dot / label colour */
  colour: string
  /** when it's due or rings (ISO), when it has a time */
  when?: string
}

export interface WidgetData {
  generated: string
  /** the board's current project */
  project: string
  /** needs attention now: overdue, ringing reminders, inside a deadline's warning, being worked on, high priority */
  now: WidgetItem[]
  /** deadlines and reminders in the next UPCOMING_DAYS days that aren't in `now` */
  soon: WidgetItem[]
  /** counts behind the lists (for "+3 more") */
  counts: { now: number; soon: number }
  /** P12 · the calendar's next two weeks (the calendar widget: Parameter "calendar") */
  days?: WidgetDay[]
}

export const UPCOMING_DAYS = 14
export const TODOS_PER_PROJECT = 3
const RED = '#FF8A8A'
const YELLOW = '#F2D16B'
const ORANGE = '#F2A541'

const ORDER: WidgetWhy[] = ['overdue', 'reminder', 'due', 'doing', 'high', 'todo']

/** What's pressing across projects. `max` caps each list (the widget shows fewer; counts say how many there were). */
export function pressing(projects: { name: string; slug: string; tickets: Ticket[] }[], current: string, now = Date.now(), max = 12): WidgetData {
  const nowItems: (WidgetItem & { o: number; t: number; r: number })[] = []
  const soonItems: (WidgetItem & { t: number })[] = []
  const horizon = now + UPCOMING_DAYS * 24 * 3600_000
  const many = projects.filter((p) => p.tickets.some((t) => t.status !== 'done')).length > 1
  for (const p of projects) {
    let todos = 0
    for (const t of [...p.tickets].sort((x, y) => x.rank - y.rank)) {
      if (t.status === 'done') continue
      const a = ticketAlert(t, now)
      const base = { kind: 'ticket' as const, id: t.key, title: t.title, slug: p.slug, project: many ? p.name : undefined }
      const dl = t.deadline ? Date.parse(t.deadline) : NaN
      const rm = t.remind ? Date.parse(t.remind) : NaN
      let why: WidgetWhy | null = null
      let label = ''
      let colour = STATUS_COLOUR[t.status]
      let when: string | undefined
      if (a.overdue) [why, label, colour, when] = ['overdue', `overdue ${relTime(t.deadline!, now).replace(/ ago$/, '')}`, RED, t.deadline]
      else if (a.ringing) [why, label, colour, when] = ['reminder', 'reminder', YELLOW, t.remind]
      else if (a.due) [why, label, colour, when] = ['due', `due ${relTime(t.deadline!, now)}`, RED, t.deadline]
      else if (t.status === 'doing') [why, label, colour] = ['doing', t.star ? '★ doing' : 'doing', ORANGE]
      else if (t.high) [why, label, colour] = ['high', 'high priority', RED]
      // the top of To do (the board's order is its priority), a few per project
      else if (t.status === 'todo' && (t.star || todos++ < TODOS_PER_PROJECT)) [why, label] = ['todo', t.star ? '★ to do' : 'to do']
      if (why) {
        // a deadline or reminder still to come shows beside "doing" / "high"
        if (!when && dl > now) [label, when] = [`${label} · due ${relTime(t.deadline!, now)}`, t.deadline]
        nowItems.push({ ...base, why, label, colour, when, o: ORDER.indexOf(why) - (t.star ? 0.5 : 0), t: when ? Date.parse(when) : Infinity, r: t.rank })
        continue
      }
      // coming up: the next deadline or reminder within the horizon
      const next = [dl > now && dl <= horizon ? (['deadline', dl] as const) : null, rm > now && rm <= horizon ? (['remind', rm] as const) : null]
        .filter((x): x is readonly ['deadline' | 'remind', number] => !!x)
        .sort((x, y) => x[1] - y[1])[0]
      if (next) {
        const iso = new Date(next[1]).toISOString()
        soonItems.push({ ...base, why: next[0], label: next[0] === 'deadline' ? `due ${relTime(iso, now)}` : `reminder ${relTime(iso, now)}`, colour: next[0] === 'deadline' ? RED : YELLOW, when: iso, t: next[1] })
      }
    }
  }
  nowItems.sort((x, y) => x.o - y.o || x.t - y.t || x.r - y.r)
  soonItems.sort((x, y) => x.t - y.t)
  const strip = (x: WidgetItem & { t: number; o?: number; r?: number }): WidgetItem => {
    const { t: _t, o: _o, r: _r, ...item } = x
    return item
  }
  return {
    generated: new Date(now).toISOString(),
    project: projects.find((p) => p.slug === current)?.name ?? '',
    now: nowItems.slice(0, max).map(strip),
    soon: soonItems.slice(0, max).map(strip),
    counts: { now: nowItems.length, soon: soonItems.length }
  }
}

// ------------------------------------------------------------------------------------------------ DS.9 calendar

/** One line of the calendar widget's agenda. */
export interface WidgetEntry {
  /** event id, or the ticket's key (for deadlines and reminders) */
  id: string
  kind: 'event' | 'deadline' | 'remind'
  slug?: string
  title: string
  /** "9:00", "9:00–10:30", "all day" */
  time: string
  /** ISO start (for "in 2 h" on the Lock Screen) */
  at: string
  allDay: boolean
  /** the type's mark: 👥 📞 ⚑ 🔔 … */
  icon: string
  /** the project's colour (none: grey) */
  colour: string
  /** red / yellow for an overdue deadline or a ringing reminder */
  alert?: string
}

export interface WidgetDay {
  /** "Today", "Tomorrow", "This Friday (5th Dec)" */
  label: string
  day: string
  entries: WidgetEntry[]
}

export const AGENDA_DAYS = 14
const TYPE_ICON: Record<string, string> = { meeting: '👥', call: '📞', social: '🍷', deadline: '⚑', talk: '🎤', teaching: '🎓', focus: '🎯', travel: '✈️', admin: '📋', health: '❤️', birthday: '🎂', reminder: '🔔', other: '•' }

/** The next AGENDA_DAYS days of the calendar (P12), days with nothing left out; today without what's already over. */
export function agenda(data: CalData, now = new Date(), days = AGENDA_DAYS, max = 40): WidgetDay[] {
  const from = startOfDay(now)
  const to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + days)
  const colour = new Map(data.projects.map((p) => [p.slug, projectColour(p).accent]))
  const out: WidgetDay[] = []
  let n = 0
  for (const [day, list] of byDay(calEntries(data, from, to, { now }))) {
    const entries: WidgetEntry[] = []
    for (const e of list) {
      // what's over today (an event that has ended, a deadline that has passed is the board's "overdue")
      const over = !e.allDay && (e.end ?? e.at).getTime() < now.getTime() && !e.ringing && !e.overdue
      if (over || n >= max) continue
      n++
      entries.push({
        id: e.kind === 'event' ? e.event!.id : e.key!,
        kind: e.kind as WidgetEntry['kind'],
        slug: e.project,
        title: e.title,
        time: e.allDay ? 'all day' : e.end && e.end.getTime() - e.at.getTime() >= 15 * 60_000 && dayKey(e.end) === day ? `${clock(e.at)}–${clock(e.end)}` : clock(e.at),
        at: e.at.toISOString(),
        allDay: e.allDay,
        icon: TYPE_ICON[e.type] ?? '•',
        colour: (e.project && colour.get(e.project)) || NO_PROJECT.accent,
        alert: e.overdue ? RED : e.ringing ? YELLOW : undefined
      })
    }
    if (entries.length) out.push({ label: dayLabel(fromDayKey(day), now), day, entries })
  }
  return out
}
