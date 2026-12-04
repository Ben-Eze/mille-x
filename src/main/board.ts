// P11 · Board: tickets as one markdown file each in projects\<slug>\tickets\ (shared/tickets.ts has the format),
// commits linked by the ticket key in their message (P11.5), and the IPC the Board pane, T.7 and O9 use.
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { ipcMain } from 'electron'
import { closesKey, deadlinePatch, remindAfterDeadline, keysInMessage, minutesLabel, nextKey, normaliseHours, normaliseTiers, prefixFor, type DeadlineTier, type WorkHours, serializeTicket, STATUS_LABEL, type Ticket, type TicketCommit, type TicketStatus } from '@shared/tickets'
import { readConfig } from './config'
import * as D from './data'
import { broadcast } from './ipc-data'
import { log } from './logger'

const { ticketsDir, listTickets } = D
const now = (): string => new Date().toISOString()
const stamp = (iso: string): string => new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const safeKey = (k: string): string => k.replace(/[^A-Za-z0-9-]/g, '')

/** The project's ticket prefix, fixed on first use so renaming the project never changes existing keys. */
export function ticketPrefix(slug: string): string {
  const p = D.getProject(slug)
  if (p.ticketPrefix) return p.ticketPrefix
  const prefix = prefixFor(p.name)
  D.saveProject({ ...p, ticketPrefix: prefix })
  return prefix
}

export const getTicket = (slug: string, key: string): Ticket | undefined => listTickets(slug).find((t) => t.key === key)

function writeTicket(slug: string, t: Ticket): Ticket {
  const dir = ticketsDir(slug)
  mkdirSync(dir, { recursive: true })
  const p = join(dir, `${safeKey(t.key)}.md`)
  const tmp = `${p}.${process.pid}.tmp`
  writeFileSync(tmp, serializeTicket(t))
  renameSync(tmp, p)
  return t
}

/** P11.6 settings (per computer): deadline tiers and working hours. */
export function reminderSettings(): { tiers: DeadlineTier[]; hours: WorkHours } {
  const r = readConfig().reminders
  return { tiers: normaliseTiers(r?.tiers), hours: normaliseHours(r?.workHours) }
}
const deadlineFields = (deadline: string | undefined): Pick<Ticket, 'deadline' | 'deadlineSet' | 'deadlineWarn'> => {
  const { tiers, hours } = reminderSettings()
  return deadlinePatch(deadline, tiers, new Date(), hours)
}

export type NewTicket = Partial<Pick<Ticket, 'title' | 'body' | 'type' | 'status' | 'star' | 'high' | 'labels' | 'refs' | 'device' | 'capture' | 'remind' | 'deadline'>>

export function createTicket(slug: string, n: NewTicket): Ticket {
  const all = listTickets(slug)
  if (n.capture) {
    const dup = all.find((t) => t.capture === n.capture)
    if (dup) return dup // phone replays are idempotent
  }
  const status = n.status ?? 'backlog'
  const col = all.filter((t) => t.status === status)
  const t: Ticket = {
    key: nextKey(ticketPrefix(slug), all.map((x) => x.key)),
    title: (n.title ?? '').trim() || 'Untitled ticket',
    status,
    type: n.type ?? 'task',
    // New tickets go to the top of their column.
    rank: col.length ? Math.min(...col.map((x) => x.rank)) - 1000 : 1000,
    star: n.star || undefined,
    high: n.high || undefined,
    labels: n.labels ?? [],
    created: now(),
    updated: now(),
    refs: n.refs ?? [],
    commits: [],
    log: [[now(), `created${n.device && n.device !== 'laptop' ? ` on the ${n.device}` : ''} in ${STATUS_LABEL[status]}`]],
    device: n.device,
    capture: n.capture,
    // P11.6: optional times, the deadline's reminder worked out from the tiers
    remind: n.remind && !remindAfterDeadline(n.remind, n.deadline) ? n.remind : undefined,
    ...(n.deadline ? deadlineFields(n.deadline) : {}),
    body: n.body ?? ''
  }
  if (t.remind) t.log.push([now(), `reminder set for ${stamp(t.remind)}`])
  if (t.deadline) t.log.push([now(), `deadline set for ${stamp(t.deadline)}`])
  writeTicket(slug, t)
  log('info', 'P11', `ticket ${t.key} created: ${t.title.slice(0, 50)}`)
  return t
}

export function updateTicket(slug: string, key: string, patch: Partial<Ticket>, note?: string): Ticket {
  const t = getTicket(slug, key)
  if (!t) throw new Error(`No ticket ${key}`)
  // P11.6: null clears a time (IPC-friendly); a new deadline gets its reminder time from the tiers (how far away it is now).
  for (const f of ['remind', 'remindSeen', 'deadline'] as const) if (f in patch && !patch[f]) patch[f] = undefined
  // A reminder after the deadline: refused when it's the reminder that moved; dropped when the deadline moved before it.
  const deadlineMoved = 'deadline' in patch && patch.deadline !== t.deadline
  const remindMoved = 'remind' in patch && patch.remind !== t.remind
  let dropped: string | undefined
  if (remindAfterDeadline('remind' in patch ? patch.remind : t.remind, 'deadline' in patch ? patch.deadline : t.deadline)) {
    if (remindMoved && !deadlineMoved) throw new Error(`A reminder can't be after the deadline (${stamp((patch.deadline ?? t.deadline)!)})`)
    dropped = patch.remind ?? t.remind
    patch.remind = undefined
    patch.remindSeen = undefined
  }
  if ('deadline' in patch && patch.deadline !== t.deadline) Object.assign(patch, deadlineFields(patch.deadline || undefined))
  const next: Ticket = { ...t, ...patch, key: t.key, updated: now() }
  const entries: [string, string][] = []
  if (dropped) entries.push([now(), `reminder (${stamp(dropped)}) deleted: it was after the new deadline`])
  else if ('remind' in patch && patch.remind !== t.remind) entries.push([now(), patch.remind ? `reminder set for ${stamp(patch.remind)}` : 'reminder cleared'])
  if ('deadline' in patch && patch.deadline !== t.deadline) entries.push([now(), patch.deadline ? `deadline set for ${stamp(patch.deadline)} (reminder ${minutesLabel(Math.round((Date.parse(patch.deadline) - Date.parse(patch.deadlineWarn!)) / 60_000))} before)` : 'deadline cleared'])
  if (patch.status && patch.status !== t.status) {
    entries.push([now(), `${STATUS_LABEL[t.status]} → ${STATUS_LABEL[patch.status]}`])
    if (patch.status === 'done') {
      next.done = now()
      next.star = undefined // finished work leaves the "being worked on" chip
    } else next.done = undefined
  }
  if (patch.star !== undefined && !!patch.star !== !!t.star) entries.push([now(), patch.star ? 'starred' : 'unstarred'])
  if (note) entries.push([now(), note])
  next.log = [...t.log, ...entries].slice(-60)
  if (!next.star) next.star = undefined
  if (!next.high) next.high = undefined
  return writeTicket(slug, next)
}

/** Deleted tickets go to tickets\_trash\ rather than disappearing. */
export function deleteTicket(slug: string, key: string): void {
  const dir = ticketsDir(slug)
  const p = join(dir, `${safeKey(key)}.md`)
  if (!existsSync(p)) return
  mkdirSync(join(dir, '_trash'), { recursive: true })
  renameSync(p, join(dir, '_trash', `${safeKey(key)}-${Date.now()}.md`))
}

// ------------------------------------------------------------------------------------------------ commits (P11.5)

const SEP = '\x1f'
const FORMAT = ['%H', '%h', '%cI', '%s'].join('%x1f')

function git(cwd: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile('git', ['-C', cwd, ...args], { timeout: 15000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, out) => resolve(err ? '' : out))
  })
}

function codeFolders(slug: string): string[] {
  const p = D.getProject(slug)
  const list = p.codeFolders.length ? p.codeFolders : [join(D.codeRoot(), slug)]
  return list.filter((f) => existsSync(f))
}

function parseLog(out: string, repo: string): TicketCommit[] {
  return out
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      const [hash, short, date, msg] = l.split(SEP)
      return { hash, short, date, msg: msg ?? '', repo }
    })
    .filter((c) => c.hash)
}

/** Recent commits in the project's code folders, newest first (for linking by hand). */
export async function recentCommits(slug: string, n = 30): Promise<TicketCommit[]> {
  const all = (await Promise.all(codeFolders(slug).map(async (f) => parseLog(await git(f, ['log', '--all', `-n${n}`, `--format=${FORMAT}`]), f)))).flat()
  const seen = new Set<string>()
  return all.filter((c) => !seen.has(c.hash) && seen.add(c.hash)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, n)
}

/**
 * Commits whose message mentions a ticket key, grouped by key. "fixes MX-12" (also closes / resolves) moves MX-12 to
 * Done once, recording the commit on the ticket so moving it back later sticks.
 */
export async function scanCommits(slug: string): Promise<Record<string, TicketCommit[]>> {
  const prefix = ticketPrefix(slug)
  const found: Record<string, TicketCommit[]> = {}
  for (const f of codeFolders(slug)) {
    const out = await git(f, ['log', '--all', '-n500', '-i', '-E', `--grep=${prefix}-[0-9]+`, `--format=${FORMAT}`])
    for (const c of parseLog(out, f)) {
      for (const k of keysInMessage(prefix, c.msg)) {
        const list = (found[k] ??= [])
        if (!list.some((x) => x.hash === c.hash)) list.push(c)
      }
    }
  }
  let changed = false
  for (const t of listTickets(slug)) {
    const closing = (found[t.key] ?? []).find((c) => closesKey(prefix, t.key, c.msg) && Date.parse(c.date) >= Date.parse(t.created) && !t.commits.some((x) => x.hash === c.hash))
    if (!closing) continue
    const wasDone = t.status === 'done'
    updateTicket(slug, t.key, { status: 'done', commits: [...t.commits, { ...closing, closes: true }] }, `closed by commit ${closing.short}`)
    if (!wasDone) log('info', 'P11', `${t.key} closed by ${closing.short}`)
    changed = true
  }
  if (changed) broadcast()
  return found
}

// ------------------------------------------------------------------------------------------------ IPC

const cur = (): string => D.currentProject().slug

const handlers: Record<string, (...a: never[]) => unknown> = {
  'board:create': (n: NewTicket) => {
    const t = createTicket(cur(), { device: 'laptop', ...n })
    broadcast()
    return t
  },
  'board:update': (key: string, patch: Partial<Ticket>, note?: string) => {
    const t = updateTicket(cur(), key, patch, note)
    broadcast()
    return t
  },
  /** Several rank/status changes from one drag. */
  'board:move': (moves: { key: string; status: TicketStatus; rank: number }[]) => {
    const slug = cur()
    for (const m of moves) {
      const t = getTicket(slug, m.key)
      if (t && (t.status !== m.status || t.rank !== m.rank)) updateTicket(slug, m.key, { status: m.status, rank: m.rank })
    }
    broadcast()
  },
  'board:delete': (key: string) => (deleteTicket(cur(), key), broadcast()),
  'board:prefix': () => ticketPrefix(cur()),
  'board:commits': () => scanCommits(cur()),
  'board:recentCommits': () => recentCommits(cur()),
  'board:linkCommit': (key: string, c: TicketCommit) => {
    const slug = cur()
    const t = getTicket(slug, key)
    if (!t || t.commits.some((x) => x.hash === c.hash)) return
    updateTicket(slug, key, { commits: [...t.commits, { ...c, manual: true }] }, `linked commit ${c.short}`)
    broadcast()
  },
  'board:unlinkCommit': (key: string, hash: string) => {
    const slug = cur()
    const t = getTicket(slug, key)
    if (!t) return
    updateTicket(slug, key, { commits: t.commits.filter((x) => x.hash !== hash) })
    broadcast()
  }
}

let scanTimer: ReturnType<typeof setInterval> | null = null

export function registerBoard(): void {
  for (const [ch, fn] of Object.entries(handlers)) {
    ipcMain.handle(ch, async (_e, ...args) => {
      try {
        return await (fn as (...a: unknown[]) => unknown)(...args)
      } catch (e) {
        log('error', 'IPC', `${ch}: ${(e as Error).message}`, { stack: (e as Error).stack })
        throw e
      }
    })
  }
  // Pick up "fixes MX-12" commits made outside mille-X (VS Code, Claude Code, the terminal) every few minutes.
  scanTimer ??= setInterval(() => {
    try {
      void scanCommits(cur())
    } catch {
      /* no roots yet */
    }
  }, 3 * 60_000)
}
