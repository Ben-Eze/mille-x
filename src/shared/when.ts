// P11.6 · Dates the way people say them. Most ticket times are within the next week or two, some a few months out,
// hardly any further, so the words follow that: "Today", "Tomorrow", "This Friday (5th Dec)", "Next Monday (8th Dec)",
// then "Mon 12th Jan", and a year only when it's far off. Plus a small parser for typed times ("fri 5pm", "in 2h").
// Pure functions on local time: used by the renderer, main (activity log) and the unit tests.

const DAY = 86_400_000
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const startOfDay = (d: Date): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate())
/** Whole calendar days from `now` to `d` (0 = today, 1 = tomorrow, -1 = yesterday). */
export const dayDiff = (d: Date, now: Date): number => Math.round((startOfDay(d).getTime() - startOfDay(now).getTime()) / DAY)
/** Monday-based week index, so "this" / "next" week follow the calendar, not a rolling 7 days. */
const weekStart = (d: Date): number => {
  const s = startOfDay(d)
  s.setDate(s.getDate() - ((s.getDay() + 6) % 7))
  return s.getTime()
}
const weekDiff = (d: Date, now: Date): number => Math.round((weekStart(d) - weekStart(now)) / (7 * DAY))

export const ordinal = (n: number): string => {
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'
  return `${n}${s}`
}
/** "9:00", "17:30" */
export const clock = (d: Date): string => `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
/** "5th Dec", with the year when it isn't within the coming ~10 months */
const dateWords = (d: Date, now: Date): string => {
  const far = Math.abs(d.getTime() - now.getTime()) > 300 * DAY
  return `${ordinal(d.getDate())} ${MONTHS[d.getMonth()]}${far ? ` ${d.getFullYear()}` : ''}`
}

/** "Today", "Tomorrow", "Yesterday", "This Friday (5th Dec)", "Next Monday (8th Dec)", "Last Friday (28th Nov)", "Mon 12th Jan". */
export function dayLabel(d: Date, now = new Date()): string {
  const n = dayDiff(d, now)
  if (n === 0) return 'Today'
  if (n === 1) return 'Tomorrow'
  if (n === -1) return 'Yesterday'
  const wd = WEEKDAYS[d.getDay()]
  const w = weekDiff(d, now)
  if (n > 0 && w === 0) return `This ${wd} (${dateWords(d, now)})`
  if (n > 0 && w === 1) return `Next ${wd} (${dateWords(d, now)})`
  if (n < 0 && n > -7) return `Last ${wd} (${dateWords(d, now)})`
  return `${wd.slice(0, 3)} ${dateWords(d, now)}`
}

/** "Today, 17:00", "This Friday (5th Dec), 9:00", "Mon 12th Jan, 17:00" */
export const whenLabel = (iso: string, now = new Date()): string => {
  const d = new Date(iso)
  return `${dayLabel(d, now)}, ${clock(d)}`
}

/** Compact, for cards and chips: "Today 17:00", "Tomorrow 9:00", "Fri 17:00", "Next Mon 9:00", "12th Jan". */
export function shortWhen(iso: string, now = new Date()): string {
  const d = new Date(iso)
  const n = dayDiff(d, now)
  const w = weekDiff(d, now)
  const wd = WEEKDAYS[d.getDay()].slice(0, 3)
  if (n === 0) return `Today ${clock(d)}`
  if (n === 1) return `Tomorrow ${clock(d)}`
  if (n === -1) return `Yesterday ${clock(d)}`
  if (n > 0 && w === 0) return `${wd} ${clock(d)}`
  if (n > 0 && w === 1) return `Next ${wd} ${clock(d)}`
  if (n < 0 && n > -7) return `Last ${wd}`
  return dateWords(d, now)
}

/** P2.3 / P4.8 · When something happened, for a column: "Today 14:02", "Yesterday", "Mon" (this past week),
 *  "12 Nov", "12 Nov 2025" (another year). */
export function pastWhen(iso: string, now = new Date()): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const n = dayDiff(d, now)
  if (n >= 0) return `Today ${clock(d)}` // today (or a clock a little ahead on another computer)
  if (n === -1) return 'Yesterday'
  if (n > -7) return WEEKDAYS[d.getDay()].slice(0, 3)
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() !== now.getFullYear() ? ` ${d.getFullYear()}` : ''}`
}

// ------------------------------------------------------------------------------------------------ typed times

export type WhenKind = 'remind' | 'deadline'
/** The time a day gets when only the day is picked: reminders in the morning, deadlines at the end of the day.
 *  The app passes the working day's start and end (Settings › Board) instead. */
export const DEFAULT_HOUR: Record<WhenKind, number> = { remind: 9, deadline: 17 }
export type WhenDefaults = Record<WhenKind, [number, number]>
const BUILT_IN: WhenDefaults = { remind: [DEFAULT_HOUR.remind, 0], deadline: [DEFAULT_HOUR.deadline, 0] }

const WD_RE = /^(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(day|nesday|sday|urday|rsday)?$/
const MONTH_RE = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*$/

function parseClock(s: string): [number, number] | null {
  if (s === 'noon' || s === 'midday') return [12, 0]
  if (s === 'midnight') return [23, 59]
  const m = s.match(/^(\d{1,2})(?:[:.h](\d{2}))?\s*(am|pm)?$/)
  if (!m) return null
  let h = Number(m[1])
  const min = Number(m[2] ?? 0)
  if (m[3] === 'pm' && h < 12) h += 12
  if (m[3] === 'am' && h === 12) h = 0
  // A bare "5" means 5 pm for a deadline-ish working day; a bare hour under 8 is read as afternoon.
  if (!m[3] && !m[2] && h >= 1 && h < 8) h += 12
  return h < 24 && min < 60 ? [h, min] : null
}

/**
 * "today", "tonight", "tomorrow 9", "fri", "fri 5pm", "next mon", "in 2h", "in 3 days", "next week", "end of week",
 * "12 jan", "jan 12", "5th dec 14:00", "12/1" (day/month), "17:00", "5pm". Returns null when it can't tell.
 */
export function parseWhen(text: string, kind: WhenKind = 'remind', now = new Date(), defaults: WhenDefaults = BUILT_IN): Date | null {
  let s = text.trim().toLowerCase().replace(/,/g, ' ').replace(/\s+/g, ' ')
  if (!s) return null
  // Relative: in 2h, in 30 min, in 3 days, in 2 weeks, +2h
  const rel = s.match(/^(?:in |\+)\s*(\d+(?:\.\d+)?)\s*(m|min|mins|minutes?|h|hrs?|hours?|d|days?|w|wks?|weeks?)$/)
  if (rel) {
    const n = Number(rel[1])
    const u = rel[2]
    const ms = /^m/.test(u) ? 60_000 : /^h/.test(u) ? 3_600_000 : /^d/.test(u) ? DAY : 7 * DAY
    const d = new Date(now.getTime() + n * ms)
    if (ms >= DAY) d.setHours(defaults[kind][0], defaults[kind][1], 0, 0)
    return d
  }
  let day: Date | null = null
  let time: [number, number] | null = null
  const set = (d: Date): void => {
    day = startOfDay(d)
  }
  const plus = (n: number): Date => new Date(now.getFullYear(), now.getMonth(), now.getDate() + n)
  const words = s.split(' ')
  for (let i = 0; i < words.length; i++) {
    const w = words[i].replace(/^at$/, '')
    if (!w) continue
    if (w === 'today') set(now)
    else if (w === 'tonight') (set(now), (time = [20, 0]))
    else if (w === 'tomorrow' || w === 'tmr' || w === 'tmrw' || w === 'tom') set(plus(1))
    else if ((w === 'next' || w === 'this') && words[i + 1] === 'week') {
      set(w === 'next' ? plus(((8 - now.getDay()) % 7) || 7) : now)
      i++
    } else if ((w === 'end' && words[i + 1] === 'of' && words[i + 2] === 'week') || w === 'eow') {
      set(plus((5 - now.getDay() + 7) % 7))
      time ??= defaults.deadline
      if (w === 'end') i += 2
    } else if ((w === 'next' || w === 'this') && WD_RE.test(words[i + 1] ?? '')) {
      const target = WEEKDAYS.findIndex((x) => x.toLowerCase().startsWith(words[i + 1].slice(0, 3)))
      let n = (target - now.getDay() + 7) % 7
      if (w === 'next') n = weekDiff(plus(n), now) === 1 ? n : n + 7 // "next fri" = Friday of next week
      set(plus(n))
      i++
    } else if (WD_RE.test(w)) {
      const target = WEEKDAYS.findIndex((x) => x.toLowerCase().startsWith(w.slice(0, 3)))
      set(plus((target - now.getDay() + 7) % 7 || 7)) // a bare weekday is the next one, never today
    } else if (/^\d{1,2}(st|nd|rd|th)?$/.test(w) && MONTH_RE.test(words[i + 1] ?? '')) {
      day = dateFor(Number(w.replace(/\D/g, '')), monthIndex(words[i + 1]), now)
      i++
    } else if (MONTH_RE.test(w) && /^\d{1,2}(st|nd|rd|th)?$/.test(words[i + 1] ?? '')) {
      day = dateFor(Number(words[i + 1].replace(/\D/g, '')), monthIndex(w), now)
      i++
    } else if (/^\d{1,2}\/\d{1,2}$/.test(w)) {
      const [d, m] = w.split('/').map(Number)
      day = dateFor(d, m - 1, now)
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(w)) {
      const [y, m, d] = w.split('-').map(Number)
      day = new Date(y, m - 1, d)
    } else {
      // time, possibly split: "5 pm"
      const joined = /^(am|pm)$/.test(words[i + 1] ?? '') ? w + words[++i] : w
      const c = parseClock(joined)
      if (!c) return null
      time = c
    }
  }
  if (!day && !time) return null
  const base: Date = day ?? startOfDay(now)
  const [h, m] = time ?? defaults[kind]
  const out = new Date(base.getFullYear(), base.getMonth(), base.getDate(), h, m, 0, 0)
  // Only a time, and it's already gone today → tomorrow.
  if (!day && out.getTime() <= now.getTime()) out.setDate(out.getDate() + 1)
  if (day && Number.isNaN(out.getTime())) return null
  return out
}

const monthIndex = (w: string): number => MONTHS.findIndex((m) => w.startsWith(m.toLowerCase()))
/** Day + month without a year: the next one to come (Jan typed in December is next January). */
function dateFor(d: number, m: number, now: Date): Date | null {
  if (m < 0 || d < 1 || d > 31) return null
  let out = new Date(now.getFullYear(), m, d)
  if (out.getMonth() !== m) return null
  if (dayDiff(out, now) < 0) out = new Date(now.getFullYear() + 1, m, d)
  return out
}

/** Monday-first weeks starting with this week, `count` weeks long, offset by `from` weeks: the picker's grid. */
export function weekGrid(from: number, count: number, now = new Date()): Date[][] {
  const start = new Date(weekStart(now))
  start.setDate(start.getDate() + from * 7)
  return Array.from({ length: count }, (_, w) => Array.from({ length: 7 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + i)))
}
