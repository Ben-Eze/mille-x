// P11.6 · Ticket reminders and deadlines. Every 30 s, across all projects: a ticket whose remind time has come (and
// that nobody has seen yet) or whose deadline reminder has come notifies once (a Windows notification when mille-X
// isn't in front, a toast inside it). Clicking the notification opens the ticket on the board and counts as seen.
// The deadline tiers (how long before a deadline to remind) and working hours (deadline reminders land inside them)
// are per-computer settings (config.json › reminders).
import { BrowserWindow, Notification, ipcMain } from 'electron'
import { DEFAULT_TIERS, DEFAULT_WORK_HOURS, deadlineWarnAt, deadlineWarnTime, isNow, normaliseHours, normaliseTiers, nowJoke, relTime, type DeadlineTier, type Ticket, type WorkHours } from '@shared/tickets'
import * as D from './data'
import { readConfig, writeConfig } from './config'
import { reminderSettings, updateTicket } from './board'
import { broadcast } from './ipc-data'
import { log } from './logger'
import { quiet } from './quiet'
import { checkEventReminders, notifyEvents } from './calendar'

/** What the renderer gets for an in-app toast, and for opening the ticket. */
export interface ReminderEvent {
  slug: string
  key: string
  title: string
  kind: 'remind' | 'deadline'
  text: string
}


const fired = new Set<string>()
let getWin: () => BrowserWindow | null = () => null
let timer: ReturnType<typeof setInterval> | null = null

const when = (iso: string): string => new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

function deadlineText(t: Ticket, now: number): string {
  if (isNow(t.deadline!, now)) return nowJoke()
  return `Due ${relTime(t.deadline!, now)} (${when(t.deadline!)})`
}

/** Bring mille-X forward with the ticket open on the board; a reminder counts as seen. */
function reveal(slug: string, key: string): void {
  const w = getWin()
  if (w) {
    if (w.isMinimized()) w.restore()
    w.show()
    w.focus()
    w.webContents.send('board:reveal', { slug, key })
  }
  try {
    const t = D.listTickets(slug).find((x) => x.key === key)
    if (t?.remind && Date.parse(t.remind) <= Date.now()) {
      updateTicket(slug, key, { remindSeen: new Date().toISOString() })
      broadcast()
    }
  } catch (e) {
    log('warn', 'P11.6', `couldn't mark ${key} seen: ${(e as Error).message}`)
  }
}

function notify(events: ReminderEvent[]): void {
  if (!events.length) return
  const w = getWin()
  for (const e of events) w?.webContents.send('board:alert', e)
  // Inside mille-X the toast is enough; outside it, a Windows notification.
  if (quiet || !Notification.isSupported() || (w && w.isFocused())) return
  const show = (title: string, body: string, onClick: () => void): void => {
    const n = new Notification({ title, body, silent: false })
    n.on('click', onClick)
    n.show()
  }
  if (events.length > 3) {
    show(`${events.length} ticket reminders`, events.map((e) => `${e.key} ${e.title}`).join('\n'), () => reveal(events[0].slug, events[0].key))
    return
  }
  for (const e of events) show(`${e.kind === 'deadline' ? '⚑' : '⏰'} ${e.key} · ${e.title}`, e.text, () => reveal(e.slug, e.key))
}

/** One pass over every project's tickets. Exported for tests. */
export function checkReminders(now = Date.now()): ReminderEvent[] {
  const out: ReminderEvent[] = []
  let projects: { slug: string }[] = []
  try {
    projects = D.listProjects()
  } catch {
    return out // no research folder yet
  }
  for (const p of projects) {
    let list: Ticket[] = []
    try {
      list = D.listTickets(p.slug)
    } catch {
      continue
    }
    for (const t of list) {
      if (t.status === 'done') continue
      if (t.remind) {
        const at = Date.parse(t.remind)
        const id = `${p.slug}|${t.key}|r|${t.remind}`
        const seen = t.remindSeen && Date.parse(t.remindSeen) >= at
        if (at <= now && !seen && !fired.has(id)) {
          fired.add(id)
          out.push({ slug: p.slug, key: t.key, title: t.title, kind: 'remind', text: t.deadline ? `Reminder · due ${relTime(t.deadline, now)}` : 'Reminder' })
        }
      }
      if (t.deadline) {
        const warn = deadlineWarnTime(t)
        const due = Date.parse(t.deadline)
        const id = `${p.slug}|${t.key}|d|${t.deadline}`
        // Only while it's coming up (or just passed): long-overdue tickets stay red on the board without nagging.
        if (warn <= now && now < due + 60 * 60_000 && !fired.has(id)) {
          fired.add(id)
          out.push({ slug: p.slug, key: t.key, title: t.title, kind: 'deadline', text: now >= due ? `Was due ${relTime(t.deadline, now)}` : deadlineText(t, now) })
        }
      }
    }
  }
  return out
}

/** Settings › Board changed: work the deadline reminders of open tickets out again. */
function retime(): number {
  const { tiers, hours } = reminderSettings()
  let n = 0
  for (const p of D.listProjects()) {
    for (const t of D.listTickets(p.slug)) {
      if (!t.deadline || t.status === 'done') continue
      const warn = deadlineWarnAt(t.deadline, t.deadlineSet ?? t.created, tiers, hours)
      if (warn !== t.deadlineWarn) {
        updateTicket(p.slug, t.key, { deadlineWarn: warn })
        n++
      }
    }
  }
  return n
}

export interface ReminderSettings {
  tiers: DeadlineTier[]
  hours: WorkHours
  defaults: { tiers: DeadlineTier[]; hours: WorkHours }
}
const settings = (): ReminderSettings => ({ ...reminderSettings(), defaults: { tiers: DEFAULT_TIERS, hours: DEFAULT_WORK_HOURS } })

export function registerReminders(win: () => BrowserWindow | null): void {
  getWin = win
  ipcMain.handle('reminders:settings', settings)
  /** Either part may be left out (kept) or null (back to the default). */
  ipcMain.handle('reminders:save', (_e, next: { tiers?: DeadlineTier[] | null; hours?: WorkHours | null }) => {
    const c = readConfig()
    const r = { ...c.reminders }
    if (next.tiers !== undefined) r.tiers = next.tiers ? normaliseTiers(next.tiers) : undefined
    if (next.hours !== undefined) r.workHours = next.hours ? normaliseHours(next.hours) : undefined
    writeConfig({ ...c, reminders: r.tiers || r.workHours ? r : undefined })
    const n = retime()
    if (n) broadcast()
    log('info', 'P11.6', `reminder settings saved; ${n} open deadline(s) retimed`)
    return settings()
  })
  ipcMain.handle('reminders:reveal', (_e, slug: string, key: string) => reveal(slug, key))
  const tick = (): void => {
    try {
      notify(checkReminders())
      // P12: calendar events' reminders, in the same pass
      notifyEvents(checkEventReminders(), getWin())
    } catch (e) {
      log('warn', 'P11.6', (e as Error).message)
    }
  }
  // First pass once the window has loaded, so the toasts have somewhere to go.
  setTimeout(tick, 8000)
  timer ??= setInterval(tick, 30_000)
}
