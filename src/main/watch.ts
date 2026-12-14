// PR · The research root changes under a running mille-X: OneDrive syncs in what the other computer did (a paper
// added on the Mac, a note, a ticket, ink). Watch the folder and refresh: the item cache is dropped and every window
// gets fresh data. Without this, what arrived after start-up stayed invisible until a restart.
import { watch, type FSWatcher } from 'node:fs'
import { BrowserWindow } from 'electron'
import * as D from './data'
import { log } from './logger'

let watcher: FSWatcher | null = null
let timer: ReturnType<typeof setTimeout> | null = null
const inks = new Set<string>()

/** Which changes matter: items, annotations, and the project files and folders the UI shows. */
export function relevant(rel: string): 'items' | 'ink' | 'project' | null {
  const p = rel.replace(/\\/g, '/')
  if (/(^|\/)\.|\.tmp$|\.part$|~\$/.test(p.split('/').pop() ?? '')) return null // temp and hidden files
  if (/^items\/[^/]+\.json$/.test(p)) return 'items'
  if (/^annotations\/[^/]+\.json$/.test(p)) return 'ink'
  if (/^calendar\/[^/]+\.json$/.test(p)) return 'project' // P12 events
  if (/^stage\/[^/]+\.deck\/deck\.json$/.test(p)) return 'project' // P10.7 a presentation's projects (or a new one synced)
  if (/^projects\/[^/]+\/(project|trails|shelf|map)\.json$/.test(p) || /^projects\/[^/]+\/(notes|tickets)\/[^/]+\.md$/.test(p)) return 'project'
  // P5.1 / P5.16: notes in folders, and the files beside them (code, CSV, pictures, links), not Recently deleted
  if (/^projects\/[^/]+\/notes\/(?!\.trash\/|images\/).+\.(md|json|ya?ml|html?|py|cpp|cc|cxx|hpp|h|m?js|cjs|tex|bib|csv|tsv|png|svg|jpe?g|link)$/i.test(p)) return 'project'
  return null
}

export function watchResearchRoot(onChange: () => void): void {
  watcher?.close()
  let root: string
  try {
    root = D.researchRoot()
  } catch {
    return
  }
  try {
    watcher = watch(root, { recursive: true }, (_ev, name) => {
      if (!name) return
      const kind = relevant(String(name))
      if (!kind) return
      if (kind === 'ink') inks.add(String(name).replace(/\\/g, '/').split('/').pop()!.replace(/\.json$/, ''))
      if (timer) clearTimeout(timer)
      // OneDrive writes in bursts (and mille-X's own writes land here too): settle, then refresh once.
      timer = setTimeout(() => {
        D.resetCache()
        onChange()
        for (const id of inks) for (const w of BrowserWindow.getAllWindows()) w.webContents.send('ink:changed', id)
        inks.clear()
      }, 700)
    })
    watcher.on('error', (e) => log('warn', 'PR', `watching the research folder stopped: ${(e as Error).message}`))
    log('info', 'PR', 'watching the research folder for changes synced from other computers')
  } catch (e) {
    log('warn', 'PR', `can't watch the research folder: ${(e as Error).message}`)
  }
}
