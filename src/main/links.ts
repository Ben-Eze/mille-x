// Links made by following, not guessing (T.3, P1.7, P1.8, P4.9, SH): Settings › Research, the activity log behind
// Journeys' sessions, the × on a "from" chip, the clipboard history's paste, and the one-time links-v2 clean-up that
// removes links guessed from what was in focus (before 5 Dec 2026), keeping a backup.
import { BrowserWindow, ipcMain, powerMonitor } from 'electron'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_RESEARCH, type ResearchSettings, type TrailEvent } from '@shared/types'
import { dropGuessed, isFollow } from '@shared/journeys'
import * as D from './data'
import { readConfig, writeConfig, writeJsonAtomic } from './config'
import { broadcast } from './ipc-data'
import { pasteIntoLastView } from './views'
import { log } from './logger'

/** How often the activity log is updated, and how far apart two ticks may be and still count as one span. */
const TICK_MS = 60_000
const JOIN_MS = 3 * TICK_MS
/** Seconds without keyboard or mouse input after which you count as away, even with mille-X in front. */
const IDLE_S = 120

export function registerLinks(): void {
  ipcMain.handle('research:get', (): ResearchSettings => D.researchSettings())
  ipcMain.handle('research:set', (_e, patch: Partial<ResearchSettings>): ResearchSettings => {
    const clean: Partial<ResearchSettings> = {}
    for (const k of Object.keys(DEFAULT_RESEARCH) as (keyof ResearchSettings)[]) if (patch[k] !== undefined) (clean as Record<string, unknown>)[k] = patch[k]
    writeConfig({ ...readConfig(), research: { ...readConfig().research, ...clean } })
    broadcast()
    return D.researchSettings()
  })
  ipcMain.handle('trail:unlink', (_e, item: string, from: string) => {
    D.unlinkTrail(D.currentProject().slug, item, from)
    log('info', 'P4.9', `link removed: ${from} → ${item}`)
    broadcast()
  })
  // SH: paste what the history put on the clipboard, into the page it was opened from, or into this window.
  ipcMain.handle('clipboard:paste', (e, intoPage: boolean) => {
    if (intoPage && pasteIntoLastView()) return
    e.sender.paste()
  })

  try {
    migrateLinksV2()
  } catch (err) {
    log('warn', 'P1.8', `links-v2 clean-up failed: ${(err as Error).message}`)
  }

  // P1.8: you're "in mille-X" while one of its windows is focused and the computer isn't idle.
  setInterval(() => {
    if (!readConfig().roots) return
    if (!BrowserWindow.getAllWindows().some((w) => w.isFocused()) || powerMonitor.getSystemIdleTime() > IDLE_S) return
    try {
      D.markActive(D.currentProject().slug, new Date().toISOString(), JOIN_MS)
    } catch {
      /* no project yet */
    }
  }, TICK_MS)
}

/** links-v2: once per research root (per computer; it's idempotent, so a second computer running it changes nothing).
 *  Trail events keep a `from` only when they were follows; items keep `openedFrom` only when a kept follow backs it. */
export function migrateLinksV2(): void {
  const cfg = readConfig()
  if (cfg.linksV2 || !cfg.roots) return
  const root = D.researchRoot()
  const dir = join(root, 'projects')
  const before: Record<string, TrailEvent[]> = {}
  const after: Record<string, TrailEvent[]> = {}
  let dropped = 0
  if (existsSync(dir))
    for (const slug of readdirSync(dir)) {
      if (slug.startsWith('_') || !existsSync(join(dir, slug, 'trails.json'))) continue
      const list = D.trails(slug)
      const r = dropGuessed(list)
      if (r.dropped) {
        before[slug] = list
        after[slug] = r.trails
        dropped += r.dropped
      }
    }
  const kept = new Set<string>()
  if (existsSync(dir))
    for (const slug of readdirSync(dir)) {
      if (slug.startsWith('_')) continue
      for (const e of after[slug] ?? D.trails(slug)) if (isFollow(e) || (e.from && (e.how === 'cited' || e.how === 'search'))) kept.add(`${e.item}<${e.from}`)
    }
  const items = D.allItems().filter((i) => i.openedFrom && !kept.has(`${i.id}<${i.openedFrom}`))
  if (dropped || items.length) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    writeJsonAtomic(join(root, '.backups', `links-v2-${stamp}.json`), { trails: before, openedFrom: Object.fromEntries(items.map((i) => [i.id, i.openedFrom])) })
    for (const [slug, list] of Object.entries(after)) D.saveTrails(slug, list)
    for (const i of items) D.updateItem(i.id, { openedFrom: undefined })
    log('info', 'P1.8', `links-v2: removed ${dropped} guessed links from trails and ${items.length} from items (backup in .backups\\links-v2-${stamp}.json)`)
  }
  writeConfig({ ...readConfig(), linksV2: new Date().toISOString() })
}
