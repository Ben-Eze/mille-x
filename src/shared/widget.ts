// DS.9 · The Home Screen widget (iPad / iPhone, through the free Scriptable app): what's most pressing, at a glance.
// PWAs can't have iOS widgets, so a small Scriptable script (served by the laptop, /api/widget.js) fetches
// /api/widget and draws it. Pure functions here: main builds the list, the unit tests check the order.
//
// The list is made of generic items (kind 'ticket' today), so calendar events can join the same two sections later
// without changing the script: it only draws title, label, colour and link.
import { relTime, STATUS_COLOUR, ticketAlert, type Ticket } from './tickets'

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
