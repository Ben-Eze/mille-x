// D1 / P5.4 · GoodNotes: a watched export folder. When GoodNotes (or any app) exports a PDF there, mille-X attaches
// it to the matching paper as its annotated version, or adds it to the Library inbox if nothing matches.
// The file stays where GoodNotes put it (referenced by path, never copied).
import { existsSync, readdirSync, readFileSync, statSync, watch, type FSWatcher } from 'node:fs'
import { basename, join } from 'node:path'
import { app, dialog, ipcMain } from 'electron'
import { matchItem } from '@shared/match'
import * as D from './data'
import { readConfig, writeConfig, writeJsonAtomic } from './config'
import { addLocalFile } from './ingest'
import { broadcast } from './ipc-data'
import { log } from './logger'

let watcher: FSWatcher | null = null
let timer: ReturnType<typeof setTimeout> | null = null
const seenFile = (): string => join(app.getPath('userData'), 'goodnotes-seen.json')

function scan(): void {
  const folder = readConfig().goodnotesFolder
  if (!folder || !existsSync(folder)) return
  let seen: Record<string, number> = {}
  try {
    seen = JSON.parse(readFileSync(seenFile(), 'utf8'))
  } catch {
    /* first scan */
  }
  let changed = false
  for (const f of readdirSync(folder)) {
    if (!/\.pdf$/i.test(f)) continue
    const p = join(folder, f)
    const m = statSync(p).mtimeMs
    if (seen[p] === m) continue
    seen[p] = m
    changed = true
    try {
      const items = D.allItems().filter((i) => i.type === 'paper' || i.type === 'pdf')
      const it = matchItem(f, items)
      const stored = D.toStoredPath(p)
      if (it && D.itemFile(it) !== p) {
        D.updateItem(it.id, { annotated: stored })
        D.addClip(D.currentProject().slug, { tag: 'TEXT', text: `GoodNotes export attached to ${it.title}`, src: `GoodNotes · ${f}`, srcItem: it.id, locator: p })
        log('info', 'P5.4', `GoodNotes export ${f} → ${it.key ?? it.title}`)
      } else if (!it) {
        addLocalFile(p, { tags: ['goodnotes', 'inbox'] })
        log('info', 'P5.4', `GoodNotes export ${f} added to the inbox`)
      }
    } catch (e) {
      log('warn', 'P5.4', `couldn't import ${f}: ${(e as Error).message}`)
    }
  }
  if (changed) {
    writeJsonAtomic(seenFile(), seen)
    broadcast()
  }
}

function startWatching(): void {
  watcher?.close()
  watcher = null
  const folder = readConfig().goodnotesFolder
  if (!folder || !existsSync(folder)) return
  scan()
  try {
    // Exports are written in bursts; wait for the file to settle.
    watcher = watch(folder, () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(scan, 2500)
    })
  } catch (e) {
    log('warn', 'P5.4', `can't watch ${basename(folder)}: ${(e as Error).message}`)
  }
}

export function registerGoodNotes(): void {
  ipcMain.handle('goodnotes:folder', () => readConfig().goodnotesFolder ?? null)
  ipcMain.handle('goodnotes:pick', async () => {
    const r = await dialog.showOpenDialog({ title: 'Folder GoodNotes exports to', properties: ['openDirectory'] })
    if (r.canceled) return readConfig().goodnotesFolder ?? null
    writeConfig({ ...readConfig(), goodnotesFolder: r.filePaths[0] })
    startWatching()
    return r.filePaths[0]
  })
  ipcMain.handle('goodnotes:clear', () => {
    const c = readConfig()
    delete c.goodnotesFolder
    writeConfig(c)
    startWatching()
  })
  ipcMain.handle('goodnotes:scan', () => scan())
  setTimeout(startWatching, 3000)
}
