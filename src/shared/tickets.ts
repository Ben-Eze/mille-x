// P11 · Board tickets as plain markdown files: projects\<slug>\tickets\<KEY>.md (one file per ticket, so phone and
// laptop edits never fight over one big file, and tickets open in VS Code / Obsidian too).
//
// The frontmatter is YAML whose values are written as JSON (a subset of YAML), one field per line:
//   ---
//   key: "MX-12"
//   title: "Implement thinned ERA5"
//   status: "backlog"
//   ...
//   ---
//   Markdown description (quotes, checklists, maths)
// Pure functions only: used by main, the renderer and the unit tests.

export type TicketStatus = 'backlog' | 'todo' | 'doing' | 'done'
export type TicketType = 'task' | 'bug' | 'idea'

export const STATUSES: TicketStatus[] = ['backlog', 'todo', 'doing', 'done']
export const STATUS_LABEL: Record<TicketStatus, string> = { backlog: 'Backlog', todo: 'To do', doing: 'Doing', done: 'Done' }
export const TYPES: TicketType[] = ['task', 'bug', 'idea']
/** Column and type colours, the same on the laptop, the iPad and the phone */
export const STATUS_COLOUR: Record<TicketStatus, string> = { backlog: '#7D8794', todo: '#7FB8FF', doing: '#F2A541', done: '#5FD39A' }
export const TYPE_COLOUR = { task: '#7FB8FF', bug: '#FF8A8A', idea: '#B59CFF' } as const

/** Where a ticket came from or what it points at (P11.3 References). Click → reopens the source. */
export interface TicketRef {
  kind: 'item' | 'url' | 'note' | 'code' | 'clip' | 'commit'
  /** short label shown on the chip, e.g. "Lam 2023 p.4", "l96.py:12" */
  label: string
  item?: string
  page?: number
  url?: string
  note?: string
  /** code file (absolute) and line */
  file?: string
  line?: number
  clip?: string
}

/** A commit linked by hand or found by its key in the message (P11.5). */
export interface TicketCommit {
  hash: string
  short: string
  msg: string
  date: string
  repo: string
  /** "fixes MX-12" style message: moved the ticket to Done */
  closes?: boolean
  /** linked by hand rather than found in the message */
  manual?: boolean
}

export interface Ticket {
  key: string
  title: string
  status: TicketStatus
  type: TicketType
  /** order inside its column, ascending */
  rank: number
  /** starred = being worked on (T.7 chip) */
  star?: boolean
  /** the one flag Jira's priority becomes */
  high?: boolean
  labels: string[]
  created: string
  updated: string
  /** when it reached Done (Done folds away after a couple of weeks) */
  done?: string
  refs: TicketRef[]
  commits: TicketCommit[]
  /** activity: [ISO time, what happened] */
  log: [string, string][]
  /** where it was created: laptop, phone, ipad */
  device?: string
  /** idempotency key for phone captures */
  capture?: string
  /** P11.6 · remind me at this time (ISO); the card turns yellow until the reminder is seen */
  remind?: string
  /** when the reminder was seen (card opened, notification clicked); seen ≥ remind → no longer yellow */
  remindSeen?: string
  /** P11.6 · due at this time (ISO); the card is red from deadlineWarn until it's done */
  deadline?: string
  /** when the deadline was set: how far away it was then picks the warning lead (DeadlineTier) */
  deadlineSet?: string
  /** when the deadline reminder fires, worked out from the tiers when the deadline is set */
  deadlineWarn?: string
  /** markdown body */
  body: string
}

const FIELDS: (keyof Ticket)[] = ['key', 'title', 'status', 'type', 'rank', 'star', 'high', 'labels', 'created', 'updated', 'done', 'device', 'capture', 'remind', 'remindSeen', 'deadline', 'deadlineSet', 'deadlineWarn', 'refs', 'commits', 'log']

export function serializeTicket(t: Ticket): string {
  const lines = ['---']
  for (const f of FIELDS) {
    const v = t[f]
    if (v === undefined || v === false || (Array.isArray(v) && v.length === 0 && f !== 'labels')) continue
    lines.push(`${f}: ${JSON.stringify(v)}`)
  }
  lines.push('---', '')
  return lines.join('\n') + (t.body.trim() ? t.body.trimEnd() + '\n' : '')
}

/** Parse a ticket file. Tolerates hand edits: plain (unquoted) YAML scalars, CRLF, missing fields. */
export function parseTicket(text: string, fallbackKey = ''): Ticket {
  const src = text.replace(/\r\n/g, '\n')
  const m = src.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/)
  const meta: Record<string, unknown> = {}
  if (m) {
    for (const line of m[1].split('\n')) {
      const kv = line.match(/^(\w+):\s?(.*)$/)
      if (!kv) continue
      const raw = kv[2].trim()
      try {
        meta[kv[1]] = JSON.parse(raw)
      } catch {
        meta[kv[1]] = raw === 'true' ? true : raw === 'false' ? false : raw.replace(/^['"]|['"]$/g, '')
      }
    }
  }
  const body = (m ? m[2] : src).replace(/^\n+/, '')
  const now = new Date().toISOString()
  const status = STATUSES.includes(meta.status as TicketStatus) ? (meta.status as TicketStatus) : 'backlog'
  const type = TYPES.includes(meta.type as TicketType) ? (meta.type as TicketType) : 'task'
  const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : [])
  const labels = Array.isArray(meta.labels) ? (meta.labels as string[]).map(String) : typeof meta.labels === 'string' && meta.labels ? meta.labels.split(',').map((s) => s.trim()).filter(Boolean) : []
  return {
    key: String(meta.key ?? fallbackKey),
    title: String(meta.title ?? (body.split('\n').find((l) => l.trim())?.replace(/^#+\s*/, '') || fallbackKey || 'Untitled')),
    status,
    type,
    rank: Number.isFinite(Number(meta.rank)) ? Number(meta.rank) : 0,
    star: meta.star === true || undefined,
    high: meta.high === true || undefined,
    labels,
    created: String(meta.created ?? now),
    updated: String(meta.updated ?? meta.created ?? now),
    done: meta.done ? String(meta.done) : undefined,
    device: meta.device ? String(meta.device) : undefined,
    capture: meta.capture ? String(meta.capture) : undefined,
    remind: isoOr(meta.remind),
    remindSeen: isoOr(meta.remindSeen),
    deadline: isoOr(meta.deadline),
    deadlineSet: isoOr(meta.deadlineSet),
    deadlineWarn: isoOr(meta.deadlineWarn),
    refs: arr<TicketRef>(meta.refs),
    commits: arr<TicketCommit>(meta.commits),
    log: arr<[string, string]>(meta.log),
    body
  }
}

/** A time from the frontmatter, normalised to ISO; hand-typed "2026-12-05 17:00" works too, rubbish is dropped. */
function isoOr(v: unknown): string | undefined {
  if (v === undefined || v === null || v === '') return undefined
  const ms = Date.parse(String(v))
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined
}

/** Project name → ticket prefix: "mille-X" → "MX", "Weekend Koopman" → "WK", "phd" → "PHD". */
export function prefixFor(name: string): string {
  const words = name.normalize('NFKD').replace(/[^A-Za-z0-9\s-]/g, '').split(/[\s-]+/).filter(Boolean)
  const p = words.length >= 2 ? words.slice(0, 3).map((w) => w[0]).join('') : (words[0] ?? 'T').slice(0, 3)
  return (/^[0-9]/.test(p) ? 'T' + p : p).toUpperCase()
}

export const keyNumber = (key: string): number => Number(key.match(/-(\d+)$/)?.[1] ?? 0)

export function nextKey(prefix: string, existing: string[]): string {
  const n = existing.filter((k) => k.startsWith(prefix + '-')).reduce((m, k) => Math.max(m, keyNumber(k)), 0)
  return `${prefix}-${n + 1}`
}

/** Ticket keys mentioned in a commit message (case-insensitive, e.g. "MX-12: …", "fixes mx-3"). */
export function keysInMessage(prefix: string, msg: string): string[] {
  const re = new RegExp(`(?<![A-Za-z0-9])${prefix}-(\\d+)(?![0-9])`, 'gi')
  return [...new Set([...msg.matchAll(re)].map((m) => `${prefix}-${m[1]}`))]
}

/** "fixes MX-12", "closes MX-12", "resolved MX-12" → true for that key. */
export function closesKey(prefix: string, key: string, msg: string): boolean {
  const n = keyNumber(key)
  return new RegExp(`\\b(fix(es|ed)?|close[sd]?|resolve[sd]?|done)\\s*:?\\s+${prefix}-${n}(?![0-9])`, 'i').test(msg)
}

/** Rank for a card placed between two neighbours (either may be missing). */
export function rankBetween(before?: number, after?: number): number {
  if (before === undefined && after === undefined) return 1000
  if (before === undefined) return after! - 1000
  if (after === undefined) return before + 1000
  return (before + after) / 2
}

/** "mx-12-short-title" for a git branch. */
export const branchName = (t: Pick<Ticket, 'key' | 'title'>): string =>
  `${t.key.toLowerCase()}-${t.title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9\s-]/g, '').trim().split(/\s+/).slice(0, 5).join('-')}`.replace(/-+$/, '')

/** Checklist progress from the markdown body: "- [x]" / "- [ ]". */
export function checklist(body: string): { done: number; total: number } {
  const all = body.match(/^\s*[-*+]\s+\[( |x|X)\]/gm) ?? []
  return { done: all.filter((l) => /\[(x|X)\]/.test(l)).length, total: all.length }
}

/** Plain-text form for the clipboard / Claude Code. */
export function ticketAsText(t: Ticket): string {
  const refs = t.refs.map((r) => `- ${r.label}${r.url ? ` <${r.url}>` : ''}${r.file ? ` (${r.file}${r.line ? ':' + r.line : ''})` : ''}`).join('\n')
  return [`${t.key}: ${t.title}`, `Status: ${STATUS_LABEL[t.status]} · ${t.type}${t.high ? ' · high priority' : ''}${t.labels.length ? ' · ' + t.labels.join(', ') : ''}`, '', t.body.trim(), refs && `\nReferences:\n${refs}`].filter((x) => x !== undefined && x !== null).join('\n').trim()
}

/** Done tickets older than this fold into "+N done" (P11.1). */
export const DONE_FOLD_DAYS = 14

// ------------------------------------------------------------------------------------------------ P11.6 reminders

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

/** A deadline at most `within` minutes away (when it's set) gets its reminder `lead` minutes before it. */
export interface DeadlineTier {
  within: number
  lead: number
}

/** Deadlines this close when they're set are "now": no countdown, just a nudge (NOW_JOKES). */
export const NOW_MINUTES = 15

/**
 * Default tiers: roughly "remind me with about 10% of the time left", rounded to times people think in. The last tier
 * catches everything further away. Settings › Board edits them (per computer).
 */
export const DEFAULT_TIERS: DeadlineTier[] = [
  { within: 4 * 60, lead: 15 }, // later today, soon → 15 min before
  { within: 24 * 60, lead: 60 }, // within a day → 1 h before
  { within: 31 * 24 * 60, lead: 24 * 60 }, // within a month → 1 day before
  { within: 62 * 24 * 60, lead: 3 * 24 * 60 }, // within two months → 3 days before
  { within: Infinity, lead: 7 * 24 * 60 } // further → 1 week before
]

/** Tiers from settings, sorted, with a catch-all last; the defaults when unusable. JSON turns Infinity into null. */
export function normaliseTiers(tiers: DeadlineTier[] | undefined | null): DeadlineTier[] {
  const ok = (tiers ?? [])
    .filter((t) => t && Number.isFinite(t.lead) && t.lead >= 0)
    .map((t) => ({ within: typeof t.within === 'number' && t.within > 0 ? t.within : Infinity, lead: t.lead }))
  if (!ok.length) return DEFAULT_TIERS
  const sorted = ok.sort((a, b) => a.within - b.within)
  sorted[sorted.length - 1] = { ...sorted[sorted.length - 1], within: Infinity }
  return sorted
}

/** Working time (local): hours as minutes after midnight, days as 0 = Sunday … 6 = Saturday. Deadline reminders
 *  land inside it. */
export interface WorkHours {
  start: number
  end: number
  days: number[]
}
export const DEFAULT_WORK_DAYS = [1, 2, 3, 4, 5]
export const DEFAULT_WORK_HOURS: WorkHours = { start: 9 * 60, end: 17 * 60, days: DEFAULT_WORK_DAYS }

export function normaliseHours(h: Partial<WorkHours> | undefined | null): WorkHours {
  const ok = (m: unknown): m is number => typeof m === 'number' && Number.isFinite(m) && m >= 0 && m <= 24 * 60
  const days = Array.isArray(h?.days) ? [...new Set(h.days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : []
  const time = h && ok(h.start) && ok(h.end) && h.start < h.end ? { start: h.start, end: h.end } : { start: DEFAULT_WORK_HOURS.start, end: DEFAULT_WORK_HOURS.end }
  return { ...time, days: days.length ? days : DEFAULT_WORK_DAYS }
}

export const isWorkDay = (d: Date, wh: Pick<WorkHours, 'days'> = DEFAULT_WORK_HOURS): boolean => (wh.days ?? DEFAULT_WORK_DAYS).includes(d.getDay())

/**
 * A moment outside working time → the end of the working day it belongs to, going back: the same day if it's after
 * hours, the day before if it's before the start, and back over days off (a Saturday → Friday's end).
 */
export function intoWorkHours(ms: number, wh: WorkHours = DEFAULT_WORK_HOURS): number {
  const d = new Date(ms)
  const m = d.getHours() * 60 + d.getMinutes()
  if (isWorkDay(d, wh) && m >= wh.start && m <= wh.end) return ms
  const out = new Date(d.getFullYear(), d.getMonth(), d.getDate() - (m < wh.start ? 1 : 0), 0, wh.end, 0, 0)
  for (let i = 0; i < 7 && !isWorkDay(out, wh); i++) out.setDate(out.getDate() - 1)
  return out.getTime()
}

/** The next working day after `from` (tomorrow, or Monday on a Friday). */
export function nextWorkDay(from: Date, wh: Pick<WorkHours, 'days'> = DEFAULT_WORK_HOURS): Date {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 1)
  for (let i = 0; i < 7 && !isWorkDay(d, wh); i++) d.setDate(d.getDate() + 1)
  return d
}

/**
 * When to warn about a deadline set at `setAt`: the lead depends on how far away the deadline was then, and the
 * warning moves earlier into working hours (never before the deadline was set).
 */
export function deadlineWarnAt(deadline: string, setAt: string, tiers?: DeadlineTier[] | null, hours?: WorkHours | null): string {
  const due = Date.parse(deadline)
  const set = Date.parse(setAt)
  const span = (due - set) / MIN
  if (span <= NOW_MINUTES) return new Date(Math.min(set, due)).toISOString()
  const tier = normaliseTiers(tiers).find((t) => span <= t.within)!
  // Never more than half the time there was, rounded down to a lead people think in (12 h, not 1242 min).
  const lead = tier.lead <= span / 2 ? tier.lead : niceFloor(span / 2)
  const warn = due - lead * MIN
  if (!hours) return new Date(warn).toISOString()
  const shifted = intoWorkHours(warn, hours)
  return new Date(shifted >= set ? shifted : warn).toISOString()
}

/** Leads in minutes that read well: 5, 10, 15, 30 min, 1, 2, 3, 6, 12 h, 1, 2, 3 days, 1 week. */
const NICE = [5, 10, 15, 30, 60, 120, 180, 360, 720, 1440, 2880, 4320, 10080]
const niceFloor = (m: number): number => [...NICE].reverse().find((n) => n <= m) ?? Math.max(1, Math.floor(m))

/** Patch fields for setting (or clearing, with undefined) a deadline now. */
export function deadlinePatch(deadline: string | undefined, tiers?: DeadlineTier[] | null, now = new Date(), hours?: WorkHours | null): Pick<Ticket, 'deadline' | 'deadlineSet' | 'deadlineWarn'> {
  if (!deadline) return { deadline: undefined, deadlineSet: undefined, deadlineWarn: undefined }
  const set = now.toISOString()
  return { deadline, deadlineSet: set, deadlineWarn: deadlineWarnAt(deadline, set, tiers, hours) }
}

/** A reminder can't come after the deadline (the same time is fine). */
export const remindAfterDeadline = (remind: string | null | undefined, deadline: string | null | undefined): boolean =>
  !!remind && !!deadline && Date.parse(remind) > Date.parse(deadline)

/** A deadline within NOW_MINUTES of now. */
export const isNow = (deadline: string, now = Date.now()): boolean => Date.parse(deadline) - now <= NOW_MINUTES * MIN

/** Said when a deadline is (almost) now. Rotates. */
export const NOW_JOKES = [
  "That's now!! Less kanbanning, more doing!",
  'Due in minutes. The board will still be here afterwards. Go!',
  "A deadline this close isn't a plan, it's a countdown. Off you go.",
  'Fifteen minutes? Close the board, open the work.',
  "Dragging this card won't make it done. Doing it will!",
  'Bold of you to schedule this for right now. Now go and do it.'
]

let jokeTurn = Math.floor(Math.random() * NOW_JOKES.length)
export const nowJoke = (): string => NOW_JOKES[jokeTurn++ % NOW_JOKES.length]

/**
 * How a card looks at `now`:
 *  ringing   its remind time has passed and nobody has seen it yet → yellow
 *  due       between the deadline reminder and the deadline → red
 *  overdue   past the deadline and not done → red, and says so
 * Done tickets never ring.
 */
export interface TicketAlert {
  ringing: boolean
  due: boolean
  overdue: boolean
}

type AlertFields = Pick<Ticket, 'status' | 'remind' | 'remindSeen' | 'deadline' | 'deadlineWarn' | 'deadlineSet' | 'created'>

export function ticketAlert(t: AlertFields, now = Date.now()): TicketAlert {
  if (t.status === 'done') return { ringing: false, due: false, overdue: false }
  const remind = t.remind ? Date.parse(t.remind) : NaN
  const ringing = remind <= now && !(t.remindSeen && Date.parse(t.remindSeen) >= remind)
  const due = t.deadline ? Date.parse(t.deadline) : NaN
  const warn = t.deadline ? Date.parse(t.deadlineWarn ?? deadlineWarnAt(t.deadline, t.deadlineSet ?? t.created)) : NaN
  return { ringing, due: warn <= now && now < due, overdue: due <= now }
}

/** Has the deadline reminder fired? (for the notification scheduler) */
export const deadlineWarnTime = (t: AlertFields): number => (t.deadline ? Date.parse(t.deadlineWarn ?? deadlineWarnAt(t.deadline, t.deadlineSet ?? t.created)) : NaN)

/** "in 15 min", "in 3 h", "in 2 days", "5 min ago"… */
export function relTime(iso: string, now = Date.now()): string {
  const d = Date.parse(iso) - now
  const a = Math.abs(d)
  const [mins, hours, days] = [Math.round(a / MIN), Math.round(a / HOUR), Math.round(a / DAY)]
  const s = mins < 60 ? `${Math.max(1, mins)} min` : hours < 24 ? `${hours} h` : days < 14 ? `${days} day${days === 1 ? '' : 's'}` : `${Math.round(a / (7 * DAY))} weeks`
  return d >= 0 ? `in ${s}` : `${s} ago`
}

/** Minutes as words for settings: 15 min, 1 h, 1 day, 2 weeks. */
export function minutesLabel(m: number): string {
  if (!Number.isFinite(m)) return 'further'
  const W = 7 * 24 * 60
  const D = 24 * 60
  const MO = 31 * D
  if (m >= MO && m % MO === 0) return `${m / MO} month${m === MO ? '' : 's'}`
  if (m >= W && m % W === 0) return `${m / W} week${m === W ? '' : 's'}`
  if (m >= D && m % D === 0) return `${m / D} day${m === D ? '' : 's'}`
  if (m >= 60 && m % 60 === 0) return `${m / 60} h`
  return `${m} min`
}

/** "15 min", "2h", "3 days", "1 week", "2 months" → minutes (settings fields). Null when unreadable. */
export function parseMinutes(s: string): number | null {
  const m = s.trim().toLowerCase().match(/^(\d+(?:\.\d+)?)\s*([a-z]*)$/)
  if (!m) return null
  const n = Number(m[1])
  const u = m[2] || 'min'
  const mult = /^(m|mins?|minutes?)$/.test(u) ? 1 : /^(h|hrs?|hours?)$/.test(u) ? 60 : /^(d|days?)$/.test(u) ? 24 * 60 : /^(w|wks?|weeks?)$/.test(u) ? 7 * 24 * 60 : /^(mo|mths?|months?)$/.test(u) ? 31 * 24 * 60 : null
  return mult === null || n <= 0 ? null : Math.round(n * mult)
}

/** P5.12 · a ticket in a note: a link, [MX-12](ticket:MX-12), so typing a key (VM-1) never makes one by accident.
 *  On a line of its own it shows as the ticket's card, inside a line as its chip. */
export const TICKET_KEY = '[A-Z][A-Z0-9]{1,9}-\\d{1,5}'
export const ticketLink = (key: string): string => `[${key}](ticket:${key})`
export const TICKET_URL = new RegExp(`^ticket:(${TICKET_KEY})$`)
/** A line that is only a ticket's link (its card): group 1 is the key. */
export const TICKET_LINK_LINE = new RegExp(`^[ \\t]*\\[[^\\]\\n]{0,200}\\]\\(ticket:(${TICKET_KEY})\\)[ \\t]*$`)
