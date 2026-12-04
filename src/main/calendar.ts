// P12 · Calendar (main): events as one JSON file each in <research root>\calendar\ (written atomically; deleted
// ones go to calendar\_trash\), every project's ticket dates, and the event reminders (notified like P11.6's ticket
// reminders, from the same 30 s pass). shared/calendar.ts has the model.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, ipcMain, Notification } from 'electron'
import { dueEventReminders, EVENT_TYPE, eventFile, newEventId, normaliseEvent, type CalData, type CalEvent, type CalTicket } from '@shared/calendar'
import { whenLabel } from '@shared/when'
import type { Ticket } from '@shared/tickets'
import * as D from './data'
import { updateTicket, reminderSettings } from './board'
import { broadcast } from './ipc-data'
import { log } from './logger'
import { quiet } from './quiet'

const calDir = (): string => join(D.researchRoot(), 'calendar')
const safeId = (id: string): string => id.replace(/[^A-Za-z0-9_-]/g, '')

export function listEvents(): CalEvent[] {
  const dir = calDir()
  if (!existsSync(dir)) return []
  const out: CalEvent[] = []
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.json')) continue
    try {
      const e = normaliseEvent(JSON.parse(readFileSync(join(dir, f), 'utf8').replace(/^﻿/, '')), f.replace(/\.json$/, ''))
      if (e) out.push(e)
    } catch (err) {
      log('warn', 'P12', `unreadable event ${f}: ${(err as Error).message}`)
    }
  }
  return out
}

/** Create (no id) or replace an event. Returns what was written. */
export function saveEvent(input: Partial<CalEvent>, device = 'laptop'): CalEvent {
  const now = new Date().toISOString()
  const old = input.id ? listEvents().find((e) => e.id === input.id) : undefined
  const e = normaliseEvent({ ...old, ...input, id: input.id || newEventId(), created: old?.created ?? now, updated: now, device: old?.device ?? device })
  if (!e) throw new Error('An event needs a start time')
  mkdirSync(calDir(), { recursive: true })
  const p = join(calDir(), `${safeId(e.id)}.json`)
  writeFileSync(`${p}.${process.pid}.tmp`, eventFile(e))
  renameSync(`${p}.${process.pid}.tmp`, p)
  log('info', 'P12', `${old ? 'changed' : 'added'} ${e.type} “${e.title.slice(0, 40)}”${device !== 'laptop' ? ` on the ${device}` : ''}`)
  return e
}

/** Deleted events go to calendar\_trash\ rather than disappearing. */
export function deleteEvent(id: string): void {
  const p = join(calDir(), `${safeId(id)}.json`)
  if (!existsSync(p)) return
  mkdirSync(join(calDir(), '_trash'), { recursive: true })
  renameSync(p, join(calDir(), '_trash', `${safeId(id)}-${Date.now()}.json`))
}

/** Every project's tickets that have a date the calendar shows (a deadline, a reminder, or when it was done). */
function calTickets(): CalTicket[] {
  const out: CalTicket[] = []
  for (const p of D.listProjects()) {
    let list: Ticket[] = []
    try {
      list = D.listTickets(p.slug)
    } catch {
      continue
    }
    for (const t of list) if (t.deadline || t.remind || t.done) out.push({ slug: p.slug, key: t.key, title: t.title, status: t.status, remind: t.remind, remindSeen: t.remindSeen, deadline: t.deadline, done: t.done })
  }
  return out
}

export function calendarData(): CalData {
  let projects: CalData['projects'] = []
  try {
    projects = D.listProjects().filter((p) => !p.archived).map((p) => ({ slug: p.slug, name: p.name, colour: p.colour }))
  } catch {
    return { events: [], tickets: [], projects: [] } // no research folder yet
  }
  return { events: listEvents(), tickets: calTickets(), projects }
}

/** A ticket's reminder or deadline moved on the calendar (any project, not only the open one). */
/** A ticket's reminder or deadline moved (or, null, removed) on the calendar: any project, not only the open one. */
export function setTicketWhen(slug: string, key: string, patch: { remind?: string | null; deadline?: string | null }, from = 'laptop'): void {
  // updateTicket reads null as "clear"
  updateTicket(slug, key, { ...patch } as Partial<Ticket>, from === 'laptop' ? 'moved on the calendar' : `moved on the ${from}'s calendar`)
}

// ------------------------------------------------------------------------------------------------ reminders

let firedFile = ''
let fired: string[] | null = null
const firedList = (): string[] => {
  if (!fired) {
    firedFile = join(app.getPath('userData'), 'calendar-notified.json')
    try {
      fired = JSON.parse(readFileSync(firedFile, 'utf8')) as string[]
    } catch {
      fired = []
    }
  }
  return fired
}

export interface EventAlert {
  id: string
  title: string
  type: string
  text: string
}

/** Event reminders that have come and weren't sent yet (kept across restarts, so a day-before one isn't repeated). */
export function checkEventReminders(now = new Date()): EventAlert[] {
  let events: CalEvent[] = []
  try {
    events = listEvents()
  } catch {
    return []
  }
  const morning = reminderSettings().hours.start
  const list = firedList()
  const out: EventAlert[] = []
  for (const r of dueEventReminders(events, now, morning)) {
    if (list.includes(r.id)) continue
    list.push(r.id)
    const meta = EVENT_TYPE[r.event.type]
    const when = r.event.allDay ? (r.at.toDateString() === now.toDateString() ? 'Today' : whenLabel(r.at.toISOString(), now).replace(/, \d+:\d+$/, '')) : whenLabel(r.at.toISOString(), now)
    out.push({ id: r.event.id, title: r.event.title, type: meta.label, text: `${meta.label} · ${when}` })
  }
  if (out.length) {
    fired = list.slice(-500)
    try {
      writeFileSync(firedFile, JSON.stringify(fired))
    } catch {
      /* best effort */
    }
  }
  return out
}

/** Toast inside mille-X; a system notification when it's behind (clicking it opens the calendar at the event). */
export function notifyEvents(alerts: EventAlert[], win: BrowserWindow | null): void {
  if (!alerts.length) return
  for (const a of alerts) win?.webContents.send('calendar:alert', a)
  if (quiet || !Notification.isSupported() || (win && win.isFocused())) return
  for (const a of alerts.slice(0, 3)) {
    const n = new Notification({ title: a.title, body: a.text, silent: false })
    n.on('click', () => {
      if (!win) return
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
      win.webContents.send('calendar:reveal', { id: a.id })
    })
    n.show()
  }
}

// ------------------------------------------------------------------------------------------------ IPC

const changed = (): void => {
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send('calendar:changed')
  broadcast()
}

export function registerCalendar(): void {
  ipcMain.handle('calendar:data', () => calendarData())
  ipcMain.handle('calendar:save', (_e, ev: Partial<CalEvent>) => {
    const out = saveEvent(ev)
    changed()
    return out
  })
  ipcMain.handle('calendar:delete', (_e, id: string) => {
    deleteEvent(id)
    changed()
  })
  ipcMain.handle('calendar:ticketWhen', (_e, slug: string, key: string, patch: { remind?: string | null; deadline?: string | null }) => {
    setTicketWhen(slug, key, patch)
    changed()
  })
  ipcMain.handle('project:colour', (_e, slug: string, colour: string | null) => {
    const p = D.getProject(slug)
    D.saveProject({ ...p, colour: colour || undefined })
    changed()
  })
}
