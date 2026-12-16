// P10.8 · The deck tray: stage\<name>.deck\tray.json (atomic) + tray\ for copied files (see src/shared/tray.ts).
// Add to deck ▸ (Notes, Reader, Board, file lists) adds here; the deck editor's Tray panel lists, places and removes.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { BrowserWindow, ipcMain } from 'electron'
import { csvCells } from '@shared/liveTables'
import { parseRefCard } from '@shared/quote'
import { placedSize, type TrayDraft, type TrayItem } from '@shared/tray'
import * as D from './data'
import { broadcast } from './ipc-data'
import { copyIntoAssets, deckDir, indexOf, liveFile, liveRef, liveSrc, writeAtomic } from './decks'
import { authorYear, mdToHtml } from './outputs'
import { isStage } from './stage'

const trayFile = (deck: string): string => join(deckDir(deck), 'tray.json')

export function readTray(deck: string): TrayItem[] {
  try {
    const j = JSON.parse(readFileSync(trayFile(deck), 'utf8')) as { items?: TrayItem[] }
    return Array.isArray(j.items) ? j.items : []
  } catch {
    return []
  }
}

function writeTray(deck: string, items: TrayItem[]): void {
  if (!existsSync(deckDir(deck))) throw new Error(`No deck called ${deck}`)
  writeAtomic(trayFile(deck), JSON.stringify({ items }, null, 2))
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send('tray:changed', deck)
}

let n = 0
const newId = (): string => `t${Date.now().toString(36).slice(-5)}${(n++).toString(36)}`

/** A file for the tray: live when it's in the code or research folder, else copied into tray\. */
function keepFile(deck: string, id: string, from: { path?: string; bytes?: Uint8Array; ext?: string }): TrayItem['src'] {
  if (from.path) {
    const ref = liveRef(from.path)
    if (ref) return { live: ref }
  }
  const dir = join(deckDir(deck), 'tray')
  mkdirSync(dir, { recursive: true })
  const ext = from.path ? extname(from.path).toLowerCase() || '.png' : `.${from.ext ?? 'png'}`
  const file = `tray/${id}${ext}`
  if (from.path) copyFileSync(from.path, join(deckDir(deck), file))
  else if (from.bytes) writeFileSync(join(deckDir(deck), file), from.bytes)
  return { file }
}

export function addToTray(deck: string, d: TrayDraft & { note?: string }): TrayItem {
  const id = newId()
  const it: TrayItem = { id, added: new Date().toISOString(), note: (d.note ?? '').trim(), kind: d.kind, ...(d.md ? { md: d.md } : {}), ...(d.from ? { from: d.from } : {}) }
  if (d.path || d.bytes) it.src = keepFile(deck, id, d)
  writeTray(deck, [...readTray(deck), it])
  broadcast() // the deck's "updated" moves it to the top of Add to deck ▸
  return it
}

const fileOf = (deck: string, src: NonNullable<TrayItem['src']>): string | null => ('live' in src ? liveFile(src.live) : join(deckDir(deck), src.file))

const TABLE_STYLE = `<style>.tray-table table{border-collapse:collapse;width:100%;font-size:30px}.tray-table th,.tray-table td{border-bottom:1px solid #d6d3cc;padding:8px 14px;text-align:left}.tray-table th{font-weight:700}</style>`
const escText = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

/** What the editor puts on the slide for an item: an image (src, live ref) or a box's HTML and starting size. */
export function placeItem(deck: string, id: string): { img?: { src: string; live?: string }; html?: string; w: number; h: number; cls: string; style?: string } {
  const it = readTray(deck).find((x) => x.id === id)
  if (!it) throw new Error('That tray item is gone')
  if (it.kind === 'image' && it.src) {
    if ('live' in it.src) return { img: { src: liveSrc(it.src.live), live: it.src.live }, w: 0, h: 0, cls: '' }
    return { img: { src: copyIntoAssets(deck, join(deckDir(deck), it.src.file)) }, w: 0, h: 0, cls: '' }
  }
  const items = D.projectData().allItems
  if (it.kind === 'csv' && it.src) {
    const f = fileOf(deck, it.src)
    if (!f || !existsSync(f)) throw new Error('The CSV file is gone')
    const cells = csvCells(readFileSync(f, 'utf8'), f).slice(0, 40)
    const md = [cells[0], cells[0].map(() => '---'), ...cells.slice(1)].map((r) => `| ${r.map((c) => c.replace(/\|/g, '\\|')).join(' | ')} |`).join('\n')
    return { html: TABLE_STYLE + mdToHtml(md, items), ...placedSize(it, cells.length), cls: 'text tray-table' }
  }
  const md = it.md ?? ''
  // a quote: the passage, then who said it and where (the key kept for the references slide, P10.5.16)
  const card = it.kind === 'quote' ? parseRefCard(md) : null
  if (card) {
    const ref = items.find((x) => x.key === card.key)
    const who = ref ? authorYear(ref) : card.key
    return { html: `<p style="font-style:italic">“${escText(card.passage)}”</p><p class="muted" style="font-size:30px" data-cite="${escText(card.key)}">— ${escText(who)}${card.page ? `, p. ${card.page}` : ''}</p>`, ...placedSize(it), cls: 'text' }
  }
  const rows = it.kind === 'table' ? md.split('\n').filter((l) => l.trim().startsWith('|')).length - 1 : 0
  const html = mdToHtml(md, items).replace(/<h2>References<\/h2>[\s\S]*$/, '')
  if (it.kind === 'table') return { html: TABLE_STYLE + html, ...placedSize(it, rows), cls: 'text tray-table' }
  if (it.kind === 'ticket') return { html, ...placedSize(it), cls: 'text tray-ticket', style: 'font-size:34px;padding:28px 36px;border-left:10px solid var(--accent);border-radius:14px;background:rgba(127,127,127,.08)' }
  return { html, ...placedSize(it), cls: 'text' }
}

/** A deck's title (its <title>), for Add to deck ▸. */
function titleOf(deck: string): string {
  try {
    const head = readFileSync(indexOf(deck), 'utf8').slice(0, 3000)
    const t = /<title>([^<]*)<\/title>/i.exec(head)?.[1]?.trim()
    if (t) return t.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  } catch {
    /* fall back to the folder's name */
  }
  return deck.replace(/\.deck$/, '')
}

export function registerTray(): void {
  /** the slide decks (not Stage talks), last edited first, with their titles and how much is in each tray */
  ipcMain.handle('tray:decks', () =>
    D.listDecks()
      .filter((d) => !isStage(d.name))
      .sort((a, b) => b.updated.localeCompare(a.updated))
      .map((d) => ({ name: d.name, title: titleOf(d.name), updated: d.updated, projects: d.projects ?? [], tray: readTray(d.name).length }))
  )
  ipcMain.handle('tray:list', (_e, deck: string) => readTray(deck))
  ipcMain.handle('tray:add', (_e, deck: string, d: TrayDraft & { note?: string }) => addToTray(deck, d))
  ipcMain.handle('tray:remove', (_e, deck: string, id: string) => {
    const all = readTray(deck)
    const at = all.findIndex((x) => x.id === id)
    if (at < 0) return null
    writeTray(deck, all.filter((x) => x.id !== id))
    return { item: all[at], at }
  })
  /** Undo a remove: put it back where it was */
  ipcMain.handle('tray:put', (_e, deck: string, item: TrayItem, at: number) => {
    const all = readTray(deck).filter((x) => x.id !== item.id)
    all.splice(Math.max(0, Math.min(at, all.length)), 0, item)
    writeTray(deck, all)
  })
  ipcMain.handle('tray:used', (_e, deck: string, id: string, used: boolean) => {
    writeTray(deck, readTray(deck).map((x) => (x.id === id ? { ...x, used } : x)))
  })
  ipcMain.handle('tray:clearUsed', (_e, deck: string) => {
    const all = readTray(deck)
    writeTray(deck, all.filter((x) => !x.used))
    return all.filter((x) => x.used)
  })
  ipcMain.handle('tray:note', (_e, deck: string, id: string, note: string) => {
    writeTray(deck, readTray(deck).map((x) => (x.id === id ? { ...x, note } : x)))
  })
  ipcMain.handle('tray:place', (_e, deck: string, id: string) => placeItem(deck, id))
}
