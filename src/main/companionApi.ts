// D1 / D2 / DS.2 · What the phone and iPad apps read and change. One compact snapshot (polled, unchanged = 204),
// details on demand, and an outbox of operations (each applied once, by id) so what you do on the phone away from
// the laptop lands when it next syncs. docs/05-companion.md says what each app is for.
import { existsSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { BrowserWindow, app } from 'electron'
import type { Item } from '@shared/types'
import { checklist, STATUSES, type Ticket } from '@shared/tickets'
import type { CItem, CNote, CTicket, Op, Snapshot } from '@shared/companion'
export type { Op } from '@shared/companion'
import * as D from './data'
import { writeJsonAtomic } from './config'
import { createTicket, getTicket, updateTicket } from './board'
import { calendarData, deleteEvent, saveEvent, setTicketWhen } from './calendar'
import { toBibtex } from './bib'
import { askClaude, terminalTail } from './terminals'
import { log } from './logger'

/** The laptop's Claude Code terminal (the Claude pane's first copy). */
const CLAUDE_TERMINAL = 'claude-code'

// ------------------------------------------------------------------------------------------------ snapshot

const short = (i: Item): string => (i.authors.length ? `${i.authors[0].split(/[\s,]+/).filter(Boolean).pop()}${i.authors.length > 1 ? ' et al.' : ''}` : i.site ?? '')

export function snapshotExtras(): Pick<Snapshot, 'tickets' | 'prefix' | 'notes' | 'library' | 'claude' | 'recent' | 'calendar' | 'colour' | 'slug'> {
  const d = D.projectData()
  const tickets = d.tickets.map((t) => {
    const c = checklist(t.body)
    return { key: t.key, title: t.title, status: t.status, type: t.type, rank: t.rank, star: t.star, high: t.high, labels: t.labels, updated: t.updated, done: t.done, check: c.total ? c : undefined, body: !!t.body.trim() }
  })
  const notes = d.notes.filter((n) => n.kind === 'note').map((n) => ({ name: n.name, title: n.title, updated: n.updated, claude: n.name.startsWith('claude-') }))
  const library = d.items.map((i) => ({ id: i.id, title: i.title, authors: short(i), year: i.year, type: i.type, status: i.status, key: i.key, url: i.url, pdf: !!i.file, ipad: i.tags.includes('ipad'), venue: i.venue, added: i.added }))
  const seen = new Set<string>()
  const recent: Snapshot['recent'] = []
  for (const e of [...d.trails].reverse()) {
    if (seen.has(e.item) || recent.length >= 25) continue
    seen.add(e.item)
    const it = D.getItem(e.item)
    if (it) recent.push({ id: it.id, title: it.title, url: it.url, pdf: !!it.file, at: e.t })
  }
  return { recent, tickets, prefix: d.tickets[0]?.key.replace(/-\d+$/, '') ?? '', notes, library, claude: !!terminalTail(CLAUDE_TERMINAL)?.claude, calendar: calendarData(), colour: d.project.colour, slug: d.project.slug }
}

/** A short hash of a snapshot, so an unchanged one isn't sent again. */
export const etag = (json: string): string => createHash('sha1').update(json).digest('hex').slice(0, 16)

// ------------------------------------------------------------------------------------------------ details

export function ticket(key: string): Ticket | undefined {
  return getTicket(D.currentProject().slug, key)
}

export function note(name: string): { name: string; title: string; text: string; updated: string } | null {
  const slug = D.currentProject().slug
  const m = D.listNotes(slug).find((n) => n.name === D.safeRel(name))
  if (!m) return null
  return { name: m.name, title: m.title, text: D.readNote(slug, m.name), updated: m.updated }
}

export function bibtex(id: string): string | null {
  const it = D.getItem(id)
  return it ? toBibtex([it]) : null
}

export function highlights(id: string): unknown {
  return D.annotations(id).highlights.map((h) => ({ id: h.id, page: h.page, rects: h.rects, colour: h.colour, text: h.text, note: h.note }))
}

export function claudeTail(): { text: string; claude: boolean } | null {
  return terminalTail(CLAUDE_TERMINAL, 80)
}

/** The PDF to send for an item, named with its citation key and title (so a saved or shared copy is recognisable). */
export function pdfFor(id: string): { path: string; name: string } | null {
  const it = D.getItem(id)
  if (!it) return null
  const path = D.itemFile(it)
  if (!path || !existsSync(path)) return null
  const title = it.title.replace(/[^\w\s-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60)
  return { path, name: `${it.key ? `${it.key} - ` : ''}${title || 'paper'}.pdf` }
}

// ------------------------------------------------------------------------------------------------ outbox

let doneFile = ''
let done: Record<string, unknown> | null = null
const results = (): Record<string, unknown> => {
  if (!done) {
    doneFile = join(app.getPath('userData'), 'companion-ops.json')
    try {
      done = JSON.parse(readFileSync(doneFile, 'utf8')) as Record<string, unknown>
    } catch {
      done = {}
    }
  }
  return done
}

const stamp = (): string => new Date().toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

/** Apply one operation from a device, once (a replay returns the first result). */
export function applyOp(op: Op, device: string): unknown {
  const r = results()
  if (op.id in r) return r[op.id]
  const out = run(op, device)
  r[op.id] = out ?? true
  // Keep the last 1000 ids: replays come within minutes or days, not months.
  const keys = Object.keys(r)
  if (keys.length > 1000) for (const k of keys.slice(0, keys.length - 1000)) delete r[k]
  writeJsonAtomic(doneFile, r)
  return out
}

function run(op: Op, device: string): unknown {
  const slug = D.currentProject().slug
  const from = device === 'ipad' ? 'ipad' : 'phone'
  switch (op.kind) {
    case 'ticket.new': {
      const t = createTicket(slug, { title: op.title, body: op.body, status: op.status, type: op.type, star: op.star, device: from, capture: op.id })
      return { key: t.key }
    }
    case 'ticket.update': {
      const p = { ...op.patch }
      if (p.status && !STATUSES.includes(p.status)) delete p.status
      const t = updateTicket(slug, op.key, p, `changed on the ${from}`)
      return { key: t.key }
    }
    case 'note.new': {
      const name = D.createNote(slug, op.title.trim() || `Note ${stamp()}`, op.body)
      log('info', 'D2', `note ${name} from the ${from}`)
      return { name }
    }
    case 'note.append': {
      const n = note(op.name)
      if (!n) return { name: D.createNote(slug, op.name.replace(/\.md$/, ''), op.text) }
      D.writeNote(slug, n.name, `${n.text.replace(/\s+$/, '')}\n\n${op.text.trim()}\n`)
      return { name: n.name }
    }
    case 'note.save': {
      const n = note(op.name)
      // Changed on the laptop since the device loaded it: keep both (the device's copy as a new note).
      if (n && n.updated !== op.base && n.text !== op.text) {
        const name = D.createNote(slug, `${n.title} (from the ${from})`, op.text.replace(/^#\s+.*\n+/, ''))
        log('warn', 'D2', `${n.name} changed on the laptop meanwhile: the ${from}'s version saved as ${name}`)
        return { name, conflict: true }
      }
      D.writeNote(slug, op.name, op.text)
      return { name: op.name }
    }
    case 'claude.save': {
      // A conversation from Claude on the phone, kept in the project's notes (claude-….md, so it's easy to find).
      const head = `_From Claude, saved on the ${from} · ${stamp()}_${op.link ? ` · [conversation](${op.link})` : ''}`
      // No title given (e.g. the share sheet): the first line, if it's short enough to be one
      const first = op.text.trim().split('\n')[0].replace(/^[#>*\s-]+/, '').trim()
      const title = op.title.trim() || (first && first.length <= 70 && !/^https?:/.test(first) ? first : `Claude chat ${stamp()}`)
      const base = `claude-${D.slugify(title)}`
      let name = `${base}.md`
      for (let i = 2; note(name); i++) name = `${base}-${i}.md`
      D.writeNote(slug, name, `# ${title}\n\n${head}\n\n${op.text.trim()}\n`)
      const file = join(D.researchRoot(), 'projects', slug, 'notes', name)
      let key: string | undefined
      if (op.ticket) key = createTicket(slug, { title, body: op.text.trim().slice(0, 4000), device: from, capture: `${op.id}-t`, refs: [{ kind: 'note', label: title.slice(0, 40), note: name }] }).key
      if (op.ask) askClaude(CLAUDE_TERMINAL, `${op.ask} (The conversation is in ${file}.)`)
      log('info', 'D2', `Claude chat saved from the ${from}: ${name}${key ? ` + ${key}` : ''}`)
      return { name, key }
    }
    case 'claude.ask': {
      const n = op.note ? note(op.note) : null
      const where = n ? ` (Context: ${join(D.researchRoot(), 'projects', slug, 'notes', n.name)}.)` : ''
      return { status: askClaude(CLAUDE_TERMINAL, `${op.prompt}${where}`) }
    }
    case 'event.save':
      return { id: saveEvent(op.event, from).id }
    case 'event.delete':
      deleteEvent(op.event)
      return { ok: true }
    case 'ticket.when':
      setTicketWhen(op.slug, op.key, op.patch, from)
      return { key: op.key }
    case 'place.show': {
      // D1.7: the iPad asks the laptop to show what it shows (the laptop's Reader opens it there).
      if (!D.getItem(op.item)) return { missing: true }
      BrowserWindow.getAllWindows().forEach((w) => w.webContents.send('companion:place', { item: op.item, page: op.page, fy: op.fy, from }))
      log('info', 'D1.7', `showing the ${from}'s place: ${op.item} p.${op.page}`)
      return { ok: true }
    }
    case 'item.update': {
      const it = D.getItem(op.item)
      if (!it) return { missing: true }
      const patch: Partial<Item> = {}
      if (op.patch.status) patch.status = op.patch.status
      if (op.patch.ipad !== undefined) patch.tags = op.patch.ipad ? [...new Set([...it.tags, 'ipad'])] : it.tags.filter((t) => t !== 'ipad')
      D.updateItem(it.id, patch)
      return { id: it.id }
    }
  }
}
