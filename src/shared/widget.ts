// DS.9 · The Home Screen widget (iPad / iPhone, through the free Scriptable app): what's most pressing, at a glance.
// PWAs can't have iOS widgets, so a small Scriptable script (served by the laptop, /api/widget.js) fetches
// /api/widget and draws it. Pure functions here: main builds the list, the unit tests check the order.
//
// The list is made of generic items (kind 'ticket' today), so calendar events can join the same two sections later
// without changing the script: it only draws title, label, colour and link.
import { relTime, STATUS_COLOUR, ticketAlert, type Ticket } from './tickets'
import { byDay, calEntries, dayKey, EVENT_TYPE, fromDayKey, startOfDay, type CalData, type EventType } from './calendar'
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
  /** the project's colour (PR.7 accent) */
  pcolour: string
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
  /** every project with something on it, most pressing first: what the small sizes say ("3 reminders · 1 deadline") */
  projects: ProjectSummary[]
  /** all projects together */
  total: SummaryCounts & { line: string; alert?: string }
  /** P12 · the calendar's next two weeks (the calendar widget: Parameter "calendar") */
  days?: WidgetDay[]
  /** the board widget's week runway: late, then today and the next six days */
  week?: RunDay[]
  /** under the small runway: "Nothing late · 2 ROM reminders Mon" */
  weekLine?: string
}

/** What's on a project's board, counted. Deadlines and reminders: the next UPCOMING_DAYS days (a ringing reminder
 *  counts as one); overdue is apart. */
export interface SummaryCounts {
  overdue: number
  /** of `reminders`, the ones ringing now */
  ringing: number
  reminders: number
  /** of `deadlines`, the ones inside their warning */
  due: number
  deadlines: number
  doing: number
  todo: number
}

export interface ProjectSummary extends SummaryCounts {
  slug: string
  name: string
  colour: string
  /** "1 overdue · 3 reminders · 1 deadline" */
  line: string
  /** red when something's overdue or due, yellow when a reminder rings */
  alert?: string
  /** the soonest deadline or reminder: "paper draft · due in 2 days" */
  next?: string
}

const ZERO: SummaryCounts = { overdue: 0, ringing: 0, reminders: 0, due: 0, deadlines: 0, doing: 0, todo: 0 }
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

/** The words for a summary, most pressing first; "to do" only when nothing is dated. */
export function summaryLine(c: SummaryCounts): string {
  const parts = [
    c.overdue && `${c.overdue} overdue`,
    c.reminders && plural(c.reminders, 'reminder'),
    c.deadlines && plural(c.deadlines, 'deadline'),
    c.doing && `${c.doing} doing`
  ].filter(Boolean) as string[]
  if (!c.overdue && !c.reminders && !c.deadlines && c.todo) parts.push(`${c.todo} to do`)
  return parts.length ? parts.join(' · ') : 'nothing pressing'
}

const alertOf = (c: SummaryCounts): string | undefined => (c.overdue || c.due ? RED : c.ringing ? YELLOW : undefined)
const weight = (c: SummaryCounts): number => c.overdue * 1e6 + (c.ringing + c.due) * 1e4 + (c.deadlines + c.reminders) * 100 + c.doing * 10 + Math.min(c.todo, 9)

export const UPCOMING_DAYS = 14
export const TODOS_PER_PROJECT = 3
const RED = '#FF8A8A'
const YELLOW = '#F2D16B'
const ORANGE = '#F2A541'

const ORDER: WidgetWhy[] = ['overdue', 'reminder', 'due', 'doing', 'high', 'todo']

/** What's pressing across projects. `max` caps each list (the widget shows fewer; counts say how many there were). */
export function pressing(projects: { name: string; slug: string; colour?: string; tickets: Ticket[] }[], current: string, now = Date.now(), max = 12): WidgetData {
  const nowItems: (WidgetItem & { o: number; t: number; r: number })[] = []
  const soonItems: (WidgetItem & { t: number })[] = []
  const horizon = now + UPCOMING_DAYS * 24 * 3600_000
  const many = projects.filter((p) => p.tickets.some((t) => t.status !== 'done')).length > 1
  const summaries: (ProjectSummary & { w: number; nextAt: number })[] = []
  for (const p of projects) {
    let todos = 0
    const pcolour = projectColour(p).accent
    const c: SummaryCounts = { ...ZERO }
    let soonest: { at: number; text: string } | null = null
    for (const t of [...p.tickets].sort((x, y) => x.rank - y.rank)) {
      if (t.status === 'done') continue
      const a = ticketAlert(t, now)
      const base = { kind: 'ticket' as const, id: t.key, title: t.title, slug: p.slug, project: many ? p.name : undefined, pcolour }
      const dl = t.deadline ? Date.parse(t.deadline) : NaN
      const rm = t.remind ? Date.parse(t.remind) : NaN
      // the counts behind the summary
      if (a.overdue) c.overdue++
      else if (dl <= horizon) [c.deadlines, c.due] = [c.deadlines + 1, c.due + (a.due ? 1 : 0)]
      if (a.ringing) [c.reminders, c.ringing] = [c.reminders + 1, c.ringing + 1]
      else if (rm > now && rm <= horizon) c.reminders++
      if (t.status === 'doing') c.doing++
      if (t.status === 'todo') c.todo++
      for (const [at, text] of [[dl, `due ${relTime(t.deadline ?? '', now)}`], [rm, `reminder ${relTime(t.remind ?? '', now)}`]] as const)
        if (at > now && at <= horizon && (!soonest || at < soonest.at)) soonest = { at, text: `${t.title} · ${text}` }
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
    const w = weight(c)
    if (w) summaries.push({ slug: p.slug, name: p.name, colour: pcolour, ...c, line: summaryLine(c), alert: alertOf(c), next: soonest?.text, w: w + (p.slug === current ? 0.5 : 0), nextAt: soonest?.at ?? Infinity })
  }
  summaries.sort((x, y) => y.w - x.w || x.nextAt - y.nextAt || x.name.localeCompare(y.name))
  const total = summaries.reduce<SummaryCounts>((acc, s) => {
    for (const k of Object.keys(ZERO) as (keyof SummaryCounts)[]) acc[k] += s[k]
    return acc
  }, { ...ZERO })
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
    counts: { now: nowItems.length, soon: soonItems.length },
    projects: summaries.map(({ w: _w, nextAt: _n, ...rest }) => rest),
    total: { ...total, line: summaryLine(total), alert: alertOf(total) }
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
const TYPE_ICON: Record<string, string> = { meeting: '👥', call: '📞', social: '🍷', deadline: '⚑', talk: '🎤', teaching: '🎓', focus: '🎯', travel: '✈️', sport: '🏃', exam: '📝', music: '🎵', art: '🎨', admin: '📋', health: '❤️', birthday: '🎂', reminder: '🔔', other: '•' }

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

// ------------------------------------------------------------------------------------------------ DS.9 week runway

/** One mark in a runway column: a ticket's deadline (square) or reminder (ring), in its project's colour, or an event
 *  (bar), in its type's colour. */
export interface RunMark {
  kind: 'deadline' | 'remind' | 'event'
  /** the ticket's key or the event's id */
  id: string
  title: string
  /** "9:00", "9:00–10:30", "all day" */
  time: string
  /** ISO start */
  at: string
  allDay: boolean
  colour: string
  /** red: overdue; yellow: a reminder ringing */
  alert?: string
  /** the project's name (tickets, and events that have one) */
  project?: string
}

export interface RunDay {
  /** "late" or the day key */
  key: string
  /** "!" for late, else "M", "T"… */
  letter: string
  /** "Late", "Fri", "Sat"… (today too) */
  short: string
  /** "Late", "Today", "Sat", "Mon"… */
  name: string
  /** the day of the month (none for late) */
  date?: number
  today?: boolean
  late?: boolean
  marks: RunMark[]
}

export const RUNWAY_DAYS = 7
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** The board widget's week: a "late" column (overdue deadlines), then today and the next RUNWAY_DAYS - 1 days.
 *  A reminder that's ringing sits on today, whenever it was set for; what's over today (an ended event, a reminder
 *  already seen) is left out. */
export function runway(data: CalData, now = new Date(), days = RUNWAY_DAYS, perDay = 12): RunDay[] {
  const from = startOfDay(now)
  const to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + days)
  const pname = new Map(data.projects.map((p) => [p.slug, p.name]))
  const pcolour = new Map(data.projects.map((p) => [p.slug, projectColour(p).accent]))
  const late: RunDay = { key: 'late', letter: '!', short: 'Late', name: 'Late', late: true, marks: [] }
  const cols: RunDay[] = []
  for (let i = 0; i < days; i++) {
    const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i)
    cols.push({ key: dayKey(d), letter: DAY_NAMES[d.getDay()][0], short: DAY_NAMES[d.getDay()], name: i === 0 ? 'Today' : DAY_NAMES[d.getDay()], date: d.getDate(), today: i === 0, marks: [] })
  }
  const time = (at: Date, end: Date | undefined, allDay: boolean): string =>
    allDay ? 'all day' : end && end.getTime() - at.getTime() >= 15 * 60_000 && dayKey(end) === dayKey(at) ? `${clock(at)}–${clock(end)}` : clock(at)
  const ticketMark = (kind: 'deadline' | 'remind', t: CalData['tickets'][number], at: Date, alert?: string): RunMark => ({
    kind, id: t.key, title: t.title, time: clock(at), at: at.toISOString(), allDay: false,
    colour: pcolour.get(t.slug) ?? NO_PROJECT.accent, alert, project: pname.get(t.slug)
  })
  // deadlines and reminders from before today that still matter
  for (const t of data.tickets) {
    if (t.status === 'done') continue
    const dl = t.deadline ? new Date(t.deadline) : null
    if (dl && dl < from) late.marks.push(ticketMark('deadline', t, dl, RED))
    const rm = t.remind ? new Date(t.remind) : null
    if (rm && rm < from && !(t.remindSeen && Date.parse(t.remindSeen) >= rm.getTime())) cols[0].marks.push(ticketMark('remind', t, rm, YELLOW))
  }
  const byKey = new Map(cols.map((c) => [c.key, c]))
  const tickets = new Map(data.tickets.map((t) => [`${t.slug}|${t.key}`, t]))
  for (const e of calEntries(data, from, to, { now })) {
    if (e.kind === 'event') {
      if (!e.allDay && (e.end ?? e.at).getTime() < now.getTime()) continue
      byKey.get(dayKey(e.at))?.marks.push({
        kind: 'event', id: e.event!.id, title: e.title, time: time(e.at, e.end, e.allDay), at: e.at.toISOString(), allDay: e.allDay,
        colour: EVENT_TYPE[e.type as EventType]?.colour ?? NO_PROJECT.accent, project: e.project ? pname.get(e.project) : undefined
      })
      continue
    }
    const t = tickets.get(`${e.project}|${e.key}`)
    if (!t || (e.kind !== 'deadline' && e.kind !== 'remind')) continue
    if (e.overdue) late.marks.push(ticketMark('deadline', t, e.at, RED))
    else byKey.get(dayKey(e.at))?.marks.push(ticketMark(e.kind, t, e.at, e.ringing ? YELLOW : undefined))
  }
  late.marks.sort((a, b) => a.at.localeCompare(b.at))
  // ringing first on today, then by time (whole days first)
  for (const c of cols) c.marks.sort((a, b) => Number(!!b.alert) - Number(!!a.alert) || Number(b.allDay) - Number(a.allDay) || a.at.localeCompare(b.at))
  return [late, ...cols].map((c) => ({ ...c, marks: c.marks.slice(0, perDay) }))
}

/** The line under the small runway: what's late, then the next day with tickets on it.
 *  "Nothing late · 2 ROM reminders Mon", "1 late · 1 deadline today", "Nothing late · 3 events this week". */
export function weekLine(week: RunDay[]): string {
  const [late, ...cols] = week
  const head = late.marks.length ? `${late.marks.length} late` : 'Nothing late'
  const next = cols.find((c) => c.marks.some((m) => m.kind !== 'event'))
  if (next) {
    const ms = next.marks.filter((m) => m.kind !== 'event')
    const rem = ms.filter((m) => m.kind === 'remind').length
    const dl = ms.length - rem
    const projects = new Set(ms.map((m) => m.project))
    const one = projects.size === 1 ? [...projects][0] : undefined
    const when = next.today ? 'today' : next.name
    // "2 ROM reminders Mon"; both kinds: "ROM: 2 reminders, 1 deadline Mon"
    if (!dl || !rem) return `${head} · ${plural(rem || dl, `${one ? `${one} ` : ''}${rem ? 'reminder' : 'deadline'}`)} ${when}`
    return `${head} · ${one ? `${one}: ` : ''}${plural(rem, 'reminder')}, ${plural(dl, 'deadline')} ${when}`
  }
  const events = cols.reduce((n, c) => n + c.marks.length, 0)
  return events ? `${head} · ${plural(events, 'event')} this week` : late.marks.length ? head : 'Clear week'
}
