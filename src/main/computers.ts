// DS.8 · Which computers share this research folder, and when each was last seen here. Every computer running
// mille-X writes .millex/computers/<name>.json in the research root every few minutes; OneDrive carries it to the
// others. If the Mac has been on all day but shows "last here yesterday", OneDrive isn't syncing between them:
// nothing the Mac does (additions, merges, deletions) will reach this computer until it does.
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { hostname, platform } from 'node:os'
import { join } from 'node:path'
import { app, ipcMain } from 'electron'
import { writeJsonAtomic } from './config'
import * as D from './data'
import { log } from './logger'

export interface Computer {
  name: string
  os: string
  version: string
  /** the research folder as that computer sees it */
  root: string
  lastSeen: string
  items: number
  self?: boolean
}

const dir = (): string => join(D.researchRoot(), '.millex', 'computers')
const fileName = (n: string): string => `${n.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'computer'}.json`
const me = (): string => hostname().replace(/\.local$/, '')

function beat(): void {
  try {
    mkdirSync(dir(), { recursive: true })
    const c: Computer = { name: me(), os: platform() === 'win32' ? 'Windows' : platform() === 'darwin' ? 'macOS' : platform(), version: `${app.getVersion()}${app.isPackaged ? '' : ' (dev)'}`, root: D.researchRoot(), lastSeen: new Date().toISOString(), items: D.allItems().length }
    writeJsonAtomic(join(dir(), fileName(me())), c)
  } catch (e) {
    log('warn', 'DS.8', `couldn't note this computer in the research folder: ${(e as Error).message}`)
  }
}

export function computers(): Computer[] {
  try {
    if (!existsSync(dir())) return []
    return readdirSync(dir())
      .filter((f) => f.endsWith('.json'))
      .map((f) => {
        try {
          return JSON.parse(readFileSync(join(dir(), f), 'utf8')) as Computer
        } catch {
          return null
        }
      })
      .filter((c): c is Computer => !!c?.name)
      .map((c) => ({ ...c, self: c.name === me() }))
      .sort((a, b) => Number(!!b.self) - Number(!!a.self) || b.lastSeen.localeCompare(a.lastSeen))
  } catch {
    return []
  }
}

export function registerComputers(): void {
  ipcMain.handle('computers:list', () => computers())
  // Not in the sandbox or tests: they use throwaway folders
  setTimeout(beat, 5000)
  setInterval(beat, 5 * 60 * 1000)
}
