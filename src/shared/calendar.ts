// P12 · Calendar: one for the whole account (not a project's), on the laptop, the phone and the iPad. It shows
//   · events, each a JSON file in <research root>\calendar\<id>.json (so phone and laptop edits never fight over one
//     file, and OneDrive syncs them like everything else), with a type (preset icon), an optional project, an optional
//     reminder and an optional repeat;
//   · every project's ticket deadlines and reminders (P11.6), read from the tickets themselves;
//   · optionally, the history of what got done (tickets reaching Done), drawn as a ribbon of days.
// Most of it is the next week or few weeks, some a few months out, hardly anything further: views, quick-add and the
// date words (shared/when.ts) follow that. Pure functions only: used by main, the apps and the unit tests.
import { parseWhen } from './when'

// ------------------------------------------------------------------------------------------------ types of event

export type EventType = 'meeting' | 'call' | 'social' | 'deadline' | 'exam' | 'talk' | 'teaching' | 'focus' | 'travel' | 'admin' | 'sport' | 'health' | 'music' | 'art' | 'birthday' | 'reminder' | 'other'

export interface EventTypeMeta {
  id: EventType
  label: string
  /** the icon's name in components/iconSet.tsx */
  icon: string
  colour: string
  /** default reminder, minutes before (0 = at the time / on the morning of the day; null = none) */
  lead: number | null
  /** default length in minutes (0 = a moment, e.g. a deadline) */
  minutes: number
  /** whole days by default (a birthday, travel) */
  allDay?: boolean
  /** words in a title that suggest this type (quick add) */
  words: RegExp
}

export const EVENT_TYPES: EventTypeMeta[] = [
  { id: 'meeting', label: 'Meeting', icon: 'people', colour: '#7FB8FF', lead: 15, minutes: 60, words: /\b(meet(ing)?|supervis\w*|1[:-]1|one[- ]to[- ]one|sync|standup|catch[- ]?up|group)\b/i },
  { id: 'call', label: 'Call', icon: 'phone', colour: '#5FD39A', lead: 10, minutes: 30, words: /\b(call|phone|zoom|teams|ring)\b/i },
  { id: 'social', label: 'Social', icon: 'glass', colour: '#EA7FA0', lead: 60, minutes: 120, words: /\b(lunch|dinner|drinks?|pub|coffee|party|brunch|social|beers?|bbq)\b/i },
  { id: 'deadline', label: 'Deadline', icon: 'flag', colour: '#FF8A8A', lead: 24 * 60, minutes: 0, words: /\b(deadline|due|submit|submission|hand[- ]?in)\b/i },
  { id: 'exam', label: 'Exam', icon: 'exam', colour: '#FF9F6B', lead: 24 * 60, minutes: 120, words: /\b(exams?|test|quiz|midterms?|finals|mock)\b/i },
  { id: 'talk', label: 'Talk / seminar', icon: 'mic', colour: '#F2A541', lead: 30, minutes: 60, words: /\b(talk|seminar|present(ation)?|colloquium|lecture|webinar|viva|defen[cs]e)\b/i },
  { id: 'teaching', label: 'Teaching', icon: 'cap', colour: '#B9C45E', lead: 30, minutes: 60, words: /\b(teach(ing)?|tutorial|class|lab session|marking|office hours|demonstrat\w*)\b/i },
  { id: 'focus', label: 'Focus time', icon: 'target', colour: '#AA8EF2', lead: null, minutes: 120, words: /\b(focus|deep work|writing|write[- ]up|reading time)\b/i },
  { id: 'travel', label: 'Travel', icon: 'plane', colour: '#4EC3B5', lead: 24 * 60, minutes: 0, allDay: true, words: /\b(travel|flight|fly|train|trip|conference|workshop|visit)\b/i },
  { id: 'admin', label: 'Admin / errand', icon: 'clipboard', colour: '#9AA3AE', lead: 60, minutes: 30, words: /\b(admin|errand|form|forms|renew|bank|post office|pay|book)\b/i },
  { id: 'sport', label: 'Sport', icon: 'sport', colour: '#4FB3E8', lead: 60, minutes: 90, words: /\b(sports?|football|soccer|tennis|squash|badminton|basketball|netball|rugby|cricket|hockey|swim(ming)?|climb(ing)?|bouldering|cycling|bike ride|match|training|gym|run|running|yoga|parkrun|5k|10k|marathon)\b/i },
  { id: 'health', label: 'Health', icon: 'heart', colour: '#E58360', lead: 60, minutes: 60, words: /\b(doctor|dentist|gp|physio|appointment|hospital|haircut|vaccine|optician)\b/i },
  { id: 'music', label: 'Music', icon: 'music', colour: '#C58BF2', lead: 60, minutes: 120, words: /\b(music|concert|gig|rehearsal|choir|band|orchestra|recital|opera|piano|guitar|violin|jam)\b/i },
  { id: 'art', label: 'Art', icon: 'art', colour: '#F0A0C8', lead: 60, minutes: 120, words: /\b(art|gallery|museum|exhibition|painting|drawing|sketch(ing)?|pottery|ceramics|life drawing)\b/i },
  { id: 'birthday', label: 'Birthday', icon: 'cake', colour: '#F2C14E', lead: 0, minutes: 0, allDay: true, words: /\b(birthday|bday|anniversary)\b/i },
  { id: 'reminder', label: 'Reminder', icon: 'bell', colour: '#E8C547', lead: 0, minutes: 0, words: /\b(remind|remember|don'?t forget)\b/i },
  { id: 'other', label: 'Other', icon: 'dot', colour: '#9AA3AE', lead: 15, minutes: 60, words: /$^/ }
]
export const EVENT_TYPE: Record<EventType, EventTypeMeta> = Object.fromEntries(EVENT_TYPES.map((t) => [t.id, t])) as Record<EventType, EventTypeMeta>
const isType = (t: unknown): t is EventType => typeof t === 'string' && t in EVENT_TYPE

/** Types whose words say more than the general ones ("Pottery class" is art, not teaching; "Birthday drinks" a
 *  birthday), tried first. */
const GUESS_FIRST: EventType[] = ['birthday', 'exam', 'sport', 'music', 'art']
/** A type from the words in a title ("Lunch with Sam" → social); "other" when nothing fits. */
export function guessType(title: string): EventType {
  return [...GUESS_FIRST.map((id) => EVENT_TYPE[id]), ...EVENT_TYPES].find((t) => t.words.test(title))?.id ?? 'other'
}

// ------------------------------------------------------------------------------------------------ events

export type Repeat = 'daily' | 'weekdays' | 'weekly' | 'fortnightly' | 'monthly'
export const REPEATS: Repeat[] = ['daily', 'weekdays', 'weekly', 'fortnightly', 'monthly']
export const REPEAT_LABEL: Record<Repeat, string> = { daily: 'Every day', weekdays: 'Every weekday', weekly: 'Every week', fortnightly: 'Every two weeks', monthly: 'Every month' }

export interface CalEvent {
  id: string
  title: string
  type: EventType
  /** ISO; for an all-day event, the local midnight of its (first) day */
  start: string
  /** ISO; a timed event's end, or an all-day event's last day (midnight); none = a moment / one day */
  end?: string
  allDay?: boolean
  /** a project's slug: the event takes that project's colour; none = account-wide */
  project?: string
  /** reminder, minutes before the start (all-day: before the morning of the day, see eventRemindAt); none = no reminder */
  remind?: number
  repeat?: Repeat
  /** last day a repeat happens on (local midnight ISO) */
  until?: string
  /** occurrences taken out of a repeat, by day ("2026-12-08") */
  skip?: string[]
  notes?: string
  /** where it was made: laptop, phone, ipad */
  device?: string
  created: string
  updated: string
}

const isoOr = (v: unknown): string | undefined => {
  if (v === undefined || v === null || v === '') return undefined
  const ms = Date.parse(String(v))
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined
}

/** An event read from a file (or sent by a device): hand edits and missing fields tolerated; null if unusable. */
export function normaliseEvent(raw: unknown, fallbackId = ''): CalEvent | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const start = isoOr(r.start)
  if (!start) return null
  const now = new Date().toISOString()
  const remind = typeof r.remind === 'number' && Number.isFinite(r.remind) && r.remind >= 0 ? Math.round(r.remind) : undefined
  return {
    id: String(r.id ?? fallbackId).replace(/[^A-Za-z0-9_-]/g, '') || fallbackId,
    title: String(r.title ?? '').trim() || 'Untitled',
    type: isType(r.type) ? r.type : 'other',
    start,
    end: isoOr(r.end),
    allDay: r.allDay === true || undefined,
    project: typeof r.project === 'string' && r.project ? r.project : undefined,
    remind,
    repeat: REPEATS.includes(r.repeat as Repeat) ? (r.repeat as Repeat) : undefined,
    until: isoOr(r.until),
    skip: Array.isArray(r.skip) ? r.skip.map(String).filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s)) : undefined,
    notes: typeof r.notes === 'string' && r.notes.trim() ? r.notes : undefined,
    device: typeof r.device === 'string' ? r.device : undefined,
    created: isoOr(r.created) ?? now,
    updated: isoOr(r.updated) ?? now
  }
}

/** Fields worth writing (undefined dropped), in a steady order so files diff well. */
export function eventFile(e: CalEvent): string {
  const keys: (keyof CalEvent)[] = ['id', 'title', 'type', 'start', 'end', 'allDay', 'project', 'remind', 'repeat', 'until', 'skip', 'notes', 'device', 'created', 'updated']
  const out: Record<string, unknown> = {}
  for (const k of keys) if (e[k] !== undefined && !(Array.isArray(e[k]) && !(e[k] as unknown[]).length)) out[k] = e[k]
  return JSON.stringify(out, null, 2) + '\n'
}

export const newEventId = (now = Date.now()): string => `ev-${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`

// ------------------------------------------------------------------------------------------------ days

const DAY = 86_400_000
export const startOfDay = (d: Date): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const addDays = (d: Date, n: number): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes())
/** "2026-12-08" in local time: the key a day goes by. */
export const dayKey = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const fromDayKey = (k: string): Date => {
  const [y, m, d] = k.split('-').map(Number)
  return new Date(y, m - 1, d)
}
/** Monday of d's week. */
export const weekStart = (d: Date): Date => {
  const s = startOfDay(d)
  s.setDate(s.getDate() - ((s.getDay() + 6) % 7))
  return s
}

// ------------------------------------------------------------------------------------------------ repeats

/** Each start of an event that falls in [from, to): the event itself, or every repeat of it (less the skipped ones). */
export function occurrences(e: CalEvent, from: Date, to: Date): Date[] {
  const first = new Date(e.start)
  const len = e.end ? Math.max(0, Date.parse(e.end) - first.getTime()) : 0
  // an event (or all-day span) that started before `from` but is still going counts
  const hits = (d: Date): boolean => d.getTime() < to.getTime() && d.getTime() + Math.max(len, e.allDay ? DAY - 1 : 0) >= from.getTime()
  if (!e.repeat) return hits(first) ? [first] : []
  const until = e.until ? addDays(startOfDay(new Date(e.until)), 1).getTime() : Infinity
  const skip = new Set(e.skip ?? [])
  const out: Date[] = []
  const step = (i: number): Date => {
    if (e.repeat === 'monthly') {
      const d = new Date(first.getFullYear(), first.getMonth() + i, first.getDate(), first.getHours(), first.getMinutes())
      return d.getDate() === first.getDate() ? d : new Date(NaN) // no 31st in this month: skipped
    }
    return addDays(first, i * (e.repeat === 'weekly' ? 7 : e.repeat === 'fortnightly' ? 14 : 1))
  }
  // Jump close to `from` rather than walking from the first one (a daily repeat from years ago)
  const per = e.repeat === 'monthly' ? 28 : e.repeat === 'weekly' ? 7 : e.repeat === 'fortnightly' ? 14 : 1
  let i = Math.max(0, Math.floor((from.getTime() - first.getTime() - len) / (per * DAY)) - 2)
  for (let n = 0; n < 2000; n++, i++) {
    const d = step(i)
    if (Number.isNaN(d.getTime())) continue
    if (d.getTime() >= to.getTime() || d.getTime() >= until) break
    if (e.repeat === 'weekdays' && (d.getDay() === 0 || d.getDay() === 6)) continue
    if (skip.has(dayKey(d))) continue
    if (hits(d)) out.push(d)
  }
  return out
}

/** The next start of an event at or after `now` (the first one if it hasn't started), or null when it's over. */
export function nextOccurrence(e: CalEvent, now = new Date()): Date | null {
  return occurrences(e, now, addDays(now, 400))[0] ?? null
}

/** When an occurrence's reminder goes off: `remind` minutes before it starts; for a whole day, before that day's
 *  morning (`morning`, minutes after midnight: the working day's start), so "on the day" is 9:00, not midnight. */
export function eventRemindAt(e: Pick<CalEvent, 'remind' | 'allDay'>, start: Date, morning = 9 * 60): Date | null {
  if (e.remind === undefined) return null
  const base = e.allDay ? new Date(start.getFullYear(), start.getMonth(), start.getDate(), 0, morning) : start
  return new Date(base.getTime() - e.remind * 60_000)
}

/** Reminders to send at `now`: occurrences whose reminder time has come, until the event starts (an all-day one: its
 *  day ends). `id` says which reminder it is (event, occurrence, lead), for sending each once. */
export function dueEventReminders(events: CalEvent[], now: Date, morning = 9 * 60): { event: CalEvent; at: Date; id: string }[] {
  const out: { event: CalEvent; at: Date; id: string }[] = []
  const from = addDays(now, -1)
  const to = addDays(now, 32) // the longest lead people use is days, not months
  for (const e of events) {
    if (e.remind === undefined) continue
    for (const at of occurrences(e, from, to)) {
      const r = eventRemindAt(e, at, morning)
      const end = e.allDay ? addDays(startOfDay(at), 1).getTime() : at.getTime() + 5 * 60_000
      if (r && r.getTime() <= now.getTime() && now.getTime() < end) out.push({ event: e, at, id: `${e.id}|${dayKey(at)}|${e.remind}|${at.getTime()}` })
    }
  }
  return out
}

// ------------------------------------------------------------------------------------------------ what the calendar shows

/** A ticket's dates, from any project (only what the calendar needs). */
export interface CalTicket {
  slug: string
  key: string
  title: string
  status: 'backlog' | 'todo' | 'doing' | 'done'
  remind?: string
  remindSeen?: string
  deadline?: string
  /** when it reached Done */
  done?: string
}
export interface CalProject {
  slug: string
  name: string
  /** project.json › colour (shared/projectColours.ts) */
  colour?: string
}
/** Everything the calendar shows, from main (laptop) or the snapshot (phone, iPad). */
export interface CalData {
  events: CalEvent[]
  tickets: CalTicket[]
  projects: CalProject[]
}

export type EntryKind = 'event' | 'deadline' | 'remind' | 'done'

/** One thing on one day of the calendar. */
export interface CalEntry {
  /** unique on screen: event id + occurrence day, or slug|key|kind */
  id: string
  kind: EntryKind
  title: string
  /** when it starts (an occurrence of a repeat starts on its own day) */
  at: Date
  end?: Date
  allDay: boolean
  type: EventType
  project?: string
  /** the ticket, for ticket entries */
  key?: string
  /** the event, for event entries */
  event?: CalEvent
  /** a ticket's deadline has passed and it isn't done */
  overdue?: boolean
  /** a ticket's reminder has come and nobody has seen it */
  ringing?: boolean
  /** a ticket that's done (its deadline, shown with the history) */
  doneTicket?: boolean
  /** an all-day span carrying on from the day before */
  cont?: boolean
}

/** Every entry that touches [from, to), sorted: by day, whole days first, then by time. `history` adds Done tickets
 *  (on the day they were done) and keeps the deadlines of done tickets (struck through). */
export function calEntries(data: CalData, from: Date, to: Date, opt: { history?: boolean; now?: Date; only?: Set<string> | null } = {}): CalEntry[] {
  const now = opt.now ?? new Date()
  const keep = (project?: string): boolean => !opt.only || opt.only.has(project ?? '')
  const out: CalEntry[] = []
  const inRange = (d: Date): boolean => d.getTime() >= from.getTime() && d.getTime() < to.getTime()
  for (const e of data.events) {
    if (!keep(e.project)) continue
    const len = e.end ? Date.parse(e.end) - Date.parse(e.start) : 0
    for (const at of occurrences(e, from, to)) {
      const base: CalEntry = { id: `${e.id}@${dayKey(at)}`, kind: 'event', title: e.title, at, end: len > 0 ? new Date(at.getTime() + len) : undefined, allDay: !!e.allDay, type: e.type, project: e.project, event: e }
      if (e.allDay && len >= DAY) {
        // one entry per day of a span (conference, holiday), each knowing it continues
        for (let d = startOfDay(at), i = 0; d.getTime() <= at.getTime() + len && i < 366; d = addDays(d, 1), i++) {
          if (inRange(d) || (i === 0 && d < from && at.getTime() + len >= from.getTime())) out.push({ ...base, id: `${base.id}+${i}`, at: d < from ? startOfDay(from) : d, cont: i > 0 || d < from })
        }
        continue
      }
      out.push(base)
    }
  }
  for (const t of data.tickets) {
    if (!keep(t.slug)) continue
    const done = t.status === 'done'
    if (t.deadline && (!done || opt.history)) {
      const d = new Date(t.deadline)
      if (inRange(d)) out.push({ id: `${t.slug}|${t.key}|d`, kind: 'deadline', title: t.title, at: d, allDay: false, type: 'deadline', project: t.slug, key: t.key, overdue: !done && d.getTime() <= now.getTime(), doneTicket: done })
    }
    if (t.remind && !done) {
      const d = new Date(t.remind)
      const ringing = d.getTime() <= now.getTime() && !(t.remindSeen && Date.parse(t.remindSeen) >= d.getTime())
      // a reminder that has gone off and been seen has done its job: it leaves the calendar
      if (inRange(d) && (ringing || d.getTime() > now.getTime())) out.push({ id: `${t.slug}|${t.key}|r`, kind: 'remind', title: t.title, at: d, allDay: false, type: 'reminder', project: t.slug, key: t.key, ringing })
    }
    if (opt.history && done && t.done) {
      const d = new Date(t.done)
      if (inRange(d)) out.push({ id: `${t.slug}|${t.key}|x`, kind: 'done', title: t.title, at: d, allDay: false, type: 'other', project: t.slug, key: t.key })
    }
  }
  return out.sort((a, b) => startOfDay(a.at).getTime() - startOfDay(b.at).getTime() || Number(b.allDay) - Number(a.allDay) || a.at.getTime() - b.at.getTime() || a.title.localeCompare(b.title))
}

/** Entries grouped by day key. */
export function byDay(entries: CalEntry[]): Map<string, CalEntry[]> {
  const m = new Map<string, CalEntry[]>()
  for (const e of entries) {
    const k = dayKey(e.at)
    const list = m.get(k)
    if (list) list.push(e)
    else m.set(k, [e])
  }
  return m
}

// ------------------------------------------------------------------------------------------------ history (done)

export interface DoneDay {
  /** "2026-12-08" */
  day: string
  /** tickets done that day, per project (slug → count) */
  per: Record<string, number>
  total: number
}

/** What got done on each day of the `weeks` weeks up to the end of this week (Monday-first columns, like a
 *  contribution graph), with totals for the summary line. */
export function doneHistory(tickets: CalTicket[], weeks: number, now = new Date(), only?: Set<string> | null): { days: DoneDay[][]; total: number; max: number; streak: number; best: string | null } {
  const start = addDays(weekStart(now), -7 * (weeks - 1))
  const end = addDays(weekStart(now), 7)
  const map = new Map<string, DoneDay>()
  for (const t of tickets) {
    if (t.status !== 'done' || !t.done || (only && !only.has(t.slug))) continue
    const d = new Date(t.done)
    if (d < start || d >= end) continue
    const k = dayKey(d)
    const day = map.get(k) ?? { day: k, per: {}, total: 0 }
    day.per[t.slug] = (day.per[t.slug] ?? 0) + 1
    day.total++
    map.set(k, day)
  }
  const days: DoneDay[][] = []
  for (let w = 0; w < weeks; w++) {
    const col: DoneDay[] = []
    for (let i = 0; i < 7; i++) {
      const k = dayKey(addDays(start, w * 7 + i))
      col.push(map.get(k) ?? { day: k, per: {}, total: 0 })
    }
    days.push(col)
  }
  const flat = days.flat()
  // streak: days in a row with something done, ending today (or yesterday, if today has nothing yet)
  let streak = 0
  const today = dayKey(now)
  const ti = flat.findIndex((d) => d.day === today)
  for (let i = flat[ti]?.total ? ti : ti - 1; i >= 0 && flat[i].total > 0; i--) streak++
  // the weekday things get done on most
  const wd = [0, 0, 0, 0, 0, 0, 0]
  for (const d of flat) wd[fromDayKey(d.day).getDay()] += d.total
  const top = Math.max(...wd)
  const NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
  return { days, total: flat.reduce((n, d) => n + d.total, 0), max: Math.max(0, ...flat.map((d) => d.total)), streak, best: top > 0 ? NAMES[wd.indexOf(top)] : null }
}

// ------------------------------------------------------------------------------------------------ quick add

export interface QuickAdd {
  title: string
  start: Date | null
  /** a day was given but no time */
  allDay: boolean
  /** minutes, from "for 2h" / "for 30 min" */
  minutes?: number
  type: EventType
}

/**
 * "Lunch with Sam fri 1pm", "Group meeting tomorrow 10 for 2h", "Paper due 12 jan", "Mum's birthday 3/2",
 * "tomorrow 9 call Alex": the time words are found at the end (or the start) of what's typed, the rest is the title,
 * and the type comes from the title's words. `start` is null when no time words were found.
 */
export function parseQuickAdd(text: string, now = new Date()): QuickAdd {
  let s = text.trim().replace(/\s+/g, ' ')
  let minutes: number | undefined
  const dur = s.match(/\s*\bfor (\d+(?:\.\d+)?)\s*(m|mins?|minutes?|h|hrs?|hours?)\b/i)
  if (dur) {
    minutes = Math.round(Number(dur[1]) * (/^h/i.test(dur[2]) ? 60 : 1))
    s = (s.slice(0, dur.index) + s.slice(dur.index! + dur[0].length)).trim()
  }
  const words = s.split(' ')
  // Two different default times: when both give the same answer, the words held a time; otherwise only a day.
  const A: [number, number] = [3, 7]
  const B: [number, number] = [4, 11]
  const parse = (w: string[]): { d: Date; timed: boolean } | null => {
    const t = w.join(' ').replace(/^(on|at|by)\s+/i, '')
    if (!t || /^(on|at|by|in)$/i.test(t)) return null
    const a = parseWhen(t, 'remind', now, { remind: A, deadline: A })
    if (!a) return null
    const b = parseWhen(t, 'remind', now, { remind: B, deadline: B })!
    return { d: a, timed: a.getTime() === b.getTime() }
  }
  const tidy = (w: string[]): string => w.join(' ').replace(/\s+(on|at|by|from)$/i, '').replace(/^(on|at|by)\s+/i, '').trim()
  // A bare number is a time only after "at" ("dinner at 7"), never in "Read chapter 3"
  const bare = (w: string[]): boolean => /^\d{1,2}$/.test(w.join(' '))
  // Longest run of time words at the end, then at the start (never the whole text: something must be left as a title)
  for (let i = 1; i < words.length; i++) {
    if (bare(words.slice(i)) && words[i - 1].toLowerCase() !== 'at') continue
    const p = parse(words.slice(i))
    if (p) return done(tidy(words.slice(0, i)), p)
  }
  for (let i = words.length - 1; i >= 1; i--) {
    if (bare(words.slice(0, i))) continue
    const p = parse(words.slice(0, i))
    if (p) return done(tidy(words.slice(i)), p)
  }
  return { title: s, start: null, allDay: false, minutes, type: guessType(s) }

  function done(title: string, p: { d: Date; timed: boolean }): QuickAdd {
    const type = guessType(title)
    const meta = EVENT_TYPE[type]
    // A day alone: a whole day for most things; a deadline on a day is due at the end of it
    if (!p.timed && type === 'deadline') return { title, start: new Date(p.d.getFullYear(), p.d.getMonth(), p.d.getDate(), 17, 0), allDay: false, minutes, type }
    if (!p.timed) return { title, start: startOfDay(p.d), allDay: true, minutes, type }
    return { title, start: p.d, allDay: false, minutes: minutes ?? (meta.minutes || undefined), type }
  }
}

/** A new event from what's typed (or an empty one on `day`), with the type's defaults. */
export function draftEvent(q: Partial<QuickAdd> & { day?: Date }, now = new Date()): Omit<CalEvent, 'id' | 'created' | 'updated'> {
  const type = q.type ?? 'other'
  const meta = EVENT_TYPE[type]
  const allDay = q.start ? !!q.allDay : !!meta.allDay
  let start: Date
  if (q.start) start = q.start
  else if (q.day) start = allDay ? startOfDay(q.day) : new Date(q.day.getFullYear(), q.day.getMonth(), q.day.getDate(), dayKey(q.day) === dayKey(now) ? Math.min(23, now.getHours() + 1) : 10, 0)
  else start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), Math.min(23, now.getHours() + 1), 0)
  const minutes = q.minutes ?? meta.minutes
  return {
    title: q.title ?? '',
    type,
    start: start.toISOString(),
    end: !allDay && minutes > 0 ? new Date(start.getTime() + minutes * 60_000).toISOString() : undefined,
    allDay: allDay || undefined,
    remind: meta.lead ?? undefined
  }
}

/** Reminder choices, minutes before (all-day: before the morning of the day). */
export const REMIND_CHOICES: { minutes: number | null; label: string; allDay: string }[] = [
  { minutes: null, label: 'None', allDay: 'None' },
  { minutes: 0, label: 'At the time', allDay: 'On the day' },
  { minutes: 10, label: '10 min before', allDay: '' },
  { minutes: 30, label: '30 min before', allDay: '' },
  { minutes: 60, label: '1 h before', allDay: '' },
  { minutes: 24 * 60, label: '1 day before', allDay: 'The day before' },
  { minutes: 7 * 24 * 60, label: '1 week before', allDay: 'A week before' }
]
