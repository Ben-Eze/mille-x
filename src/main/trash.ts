// D32 · Recently deleted for tickets, calendar events and library items: deleting moves the file(s) into a _trash folder
// next to them (plain folders, so they sync like everything else), where they can be restored or deleted for good, and
// are removed for good after 30 days. Notes have their own (data.ts, P5.1); this is the same idea for the rest.
//   tickets   projects\<slug>\tickets\_trash\<KEY>-<deleted ms>.md      (board.ts deleteTicket)
//   events    calendar\_trash\<id>-<deleted ms>.json                     (calendar.ts deleteEvent)
//   items     items\_trash\<deleted ms>__<id>\ item.json, meta.json, annotations.json, the paper's file
import { BrowserWindow, ipcMain } from 'electron'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import type { Item, Trashed, TrashKind } from '@shared/types'
import { parseTicket } from '@shared/tickets'
import { normaliseEvent } from '@shared/calendar'
import * as D from './data'
import { broadcast } from './ipc-data'
import { log } from './logger'

const KEEP_MS = 30 * 24 * 3600 * 1000
const ticketTrash = (): string => join(D.ticketsDir(D.currentProject().slug), '_trash')
const eventTrash = (): string => join(D.researchRoot(), 'calendar', '_trash')
const itemTrash = (): string => join(D.researchRoot(), 'items', '_trash')
const TICKET = /^(.+)-(\d{10,})\.md$/
const EVENT = /^(.+)-(\d{10,})\.json$/
const ITEM = /^(\d{10,})__(.+)$/

const iso = (ms: number): string => new Date(ms).toISOString()
const expired = (ms: number): boolean => Date.now() - ms > KEEP_MS
const surname = (a?: string): string => (a ?? '').trim().split(/\s+/).pop() ?? ''

function readJson<T>(p: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(p, 'utf8').replace(/^\uFEFF/, '')) as T
  } catch {
    return fallback
  }
}

// ------------------------------------------------------------------------------------------------ list

export function listTrashed(kind: TrashKind): Trashed[] {
  const out: Trashed[] = []
  if (kind === 'ticket' || kind === 'event') {
    const dir = kind === 'ticket' ? ticketTrash() : eventTrash()
    if (!existsSync(dir)) return []
    for (const f of readdirSync(dir)) {
      const m = (kind === 'ticket' ? TICKET : EVENT).exec(f)
      if (!m) continue
      const ms = Number(m[2])
      const p = join(dir, f)
      if (expired(ms)) {
        unlinkSync(p)
        continue
      }
      if (kind === 'ticket') {
        const t = parseTicket(readFileSync(p, 'utf8'), m[1])
        out.push({ kind, id: f, ref: t.key || m[1], title: t.title || m[1], sub: t.key || m[1], deleted: iso(ms), expires: iso(ms + KEEP_MS) })
      } else {
        const e = normaliseEvent(readJson(p, null), m[1])
        out.push({ kind, id: f, ref: e?.id ?? m[1], title: e?.title || 'Event', at: e?.start, allDay: e?.allDay, deleted: iso(ms), expires: iso(ms + KEEP_MS) })
      }
    }
  } else {
    const dir = itemTrash()
    if (!existsSync(dir)) return []
    for (const f of readdirSync(dir)) {
      const m = ITEM.exec(f)
      if (!m || !statSync(join(dir, f)).isDirectory()) continue
      const ms = Number(m[1])
      if (expired(ms)) {
        rmSync(join(dir, f), { recursive: true, force: true })
        continue
      }
      const it = readJson<Item | null>(join(dir, f, 'item.json'), null)
      const sub = it ? [surname(it.authors?.[0]), it.year].filter(Boolean).join(' ') : ''
      out.push({ kind, id: f, ref: it?.id ?? m[2], title: it?.title || m[2], sub: sub || undefined, deleted: iso(ms), expires: iso(ms + KEEP_MS) })
    }
  }
  return out.sort((a, b) => b.deleted.localeCompare(a.deleted))
}

// ------------------------------------------------------------------------------------------------ items

interface ItemMeta {
  /** the projects it was in */
  projects: string[]
  /** its file as stored on the item, when the file was moved into the trash with it */
  file?: string
  /** that file's name in the trash folder */
  fileName?: string
}

/** Delete a library item: its record, annotations and (if it's in the research root) its file go to items\_trash\, and
 *  it leaves every project it was in (restoring puts it back in them). */
export function trashItem(id: string): void {
  const it = D.getItem(id)
  if (!it) return
  const root = D.researchRoot()
  const dir = join(itemTrash(), `${Date.now()}__${id}`)
  mkdirSync(dir, { recursive: true })
  const meta: ItemMeta = { projects: [] }
  for (const p of D.listProjects()) {
    if (!p.members.includes(id)) continue
    meta.projects.push(p.slug)
    D.removeMember(p.slug, id)
  }
  const f = D.itemFile(it)
  if (f && existsSync(f) && f.toLowerCase().startsWith(root.toLowerCase())) {
    meta.file = it.file
    meta.fileName = basename(f)
    renameSync(f, join(dir, meta.fileName))
  }
  const ann = join(root, 'annotations', `${id}.json`)
  if (existsSync(ann)) renameSync(ann, join(dir, 'annotations.json'))
  writeFileSync(join(dir, 'item.json'), JSON.stringify(it, null, 2))
  writeFileSync(join(dir, 'meta.json'), JSON.stringify(meta, null, 2))
  D.forgetItem(id)
  log('info', 'D32', `deleted ${it.key ?? it.title} (to items\\_trash)`)
}

function restoreItem(folder: string): string {
  const dir = join(itemTrash(), basename(folder))
  const it = readJson<Item | null>(join(dir, 'item.json'), null)
  if (!it) throw new Error('That item can’t be read')
  if (D.getItem(it.id)) throw new Error(`${it.title} is in the library again`)
  const meta = readJson<ItemMeta>(join(dir, 'meta.json'), { projects: [] })
  let item = it
  if (meta.file && meta.fileName && existsSync(join(dir, meta.fileName))) {
    let to = D.fromStoredPath(meta.file)
    // a file of that name came back meanwhile: keep both
    if (existsSync(to)) to = join(dirname(to), `${basename(to, extname(to))} (restored)${extname(to)}`)
    mkdirSync(dirname(to), { recursive: true })
    renameSync(join(dir, meta.fileName), to)
    item = { ...it, file: D.toStoredPath(to) }
  }
  const ann = join(dir, 'annotations.json')
  const annTo = join(D.researchRoot(), 'annotations', `${it.id}.json`)
  if (existsSync(ann) && !existsSync(annTo)) {
    mkdirSync(dirname(annTo), { recursive: true })
    renameSync(ann, annTo)
  }
  D.putItem(item)
  const slugs = new Set(D.listProjects().map((p) => p.slug))
  for (const s of meta.projects) if (slugs.has(s)) D.addMember(s, it.id)
  rmSync(dir, { recursive: true, force: true })
  return it.id
}

// ------------------------------------------------------------------------------------------------ restore / purge

/** Put it back; returns what it was (ticket key, event id, item id). */
export function restoreTrashed(kind: TrashKind, id: string): string {
  const f = basename(id)
  if (kind === 'item') return restoreItem(f)
  if (kind === 'ticket') {
    const m = TICKET.exec(f)
    if (!m) throw new Error('Not a deleted ticket')
    const to = join(D.ticketsDir(D.currentProject().slug), `${m[1]}.md`)
    if (existsSync(to)) throw new Error(`${m[1]} is taken by another ticket now`)
    renameSync(join(ticketTrash(), f), to)
    return m[1]
  }
  const m = EVENT.exec(f)
  if (!m) throw new Error('Not a deleted event')
  const to = join(D.researchRoot(), 'calendar', `${m[1]}.json`)
  if (existsSync(to)) throw new Error('That event is in the calendar again')
  renameSync(join(eventTrash(), f), to)
  return m[1]
}

export function purgeTrashed(kind: TrashKind, id: string): void {
  const f = basename(id)
  const p = join(kind === 'ticket' ? ticketTrash() : kind === 'event' ? eventTrash() : itemTrash(), f)
  if (!existsSync(p)) return
  if (kind === 'item') rmSync(p, { recursive: true, force: true })
  else unlinkSync(p)
}

// ------------------------------------------------------------------------------------------------ IPC

const changed = (kind: TrashKind): void => {
  if (kind === 'event') for (const w of BrowserWindow.getAllWindows()) w.webContents.send('calendar:changed')
  broadcast()
}

export function registerTrash(): void {
  ipcMain.handle('trash:list', (_e, kind: TrashKind) => listTrashed(kind))
  ipcMain.handle('trash:restore', (_e, kind: TrashKind, id: string) => {
    const ref = restoreTrashed(kind, id)
    changed(kind)
    return ref
  })
  ipcMain.handle('trash:purge', (_e, kind: TrashKind, id: string) => {
    purgeTrashed(kind, id)
    changed(kind)
  })
  ipcMain.handle('item:delete', (_e, id: string) => {
    trashItem(id)
    broadcast()
  })
}
