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
  /** markdown body */
  body: string
}

const FIELDS: (keyof Ticket)[] = ['key', 'title', 'status', 'type', 'rank', 'star', 'high', 'labels', 'created', 'updated', 'done', 'device', 'capture', 'refs', 'commits', 'log']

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
    refs: arr<TicketRef>(meta.refs),
    commits: arr<TicketCommit>(meta.commits),
    log: arr<[string, string]>(meta.log),
    body
  }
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
