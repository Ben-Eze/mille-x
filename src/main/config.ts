// App config and the two storage roots (PR, D12). Config lives in the per-machine user-data folder, never in OneDrive.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import type { AppConfig, RootSuggestions, RootsCheck } from '@shared/api'

let configPath = ''

export function initConfig(userData: string): void {
  configPath = join(userData, 'config.json')
}

export function readConfig(): AppConfig {
  try {
    return JSON.parse(readFileSync(configPath, 'utf8')) as AppConfig
  } catch {
    return { version: 1 }
  }
}

/** Write JSON atomically (temp file + rename), as required for anything that may sit in a synced folder. */
export function writeJsonAtomic(path: string, data: unknown): void {
  mkdirSync(dirname(path), { recursive: true })
  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(data, null, 2))
  renameSync(tmp, path)
}

export function writeConfig(c: AppConfig): AppConfig {
  writeJsonAtomic(configPath, c)
  return c
}

function oneDriveDirs(): string[] {
  const env = process.env
  return [env.OneDriveCommercial, env.OneDrive, env.OneDriveConsumer].filter((d): d is string => !!d)
}

export function suggestRoots(): RootSuggestions {
  const od = oneDriveDirs()[0] ?? null
  const research = join(od ?? join(homedir(), 'Documents'), 'mille-x')
  // D12: code root D:\mille-x when a D: drive exists, otherwise a local folder outside OneDrive.
  const code = process.platform === 'win32' && existsSync('D:\\') ? 'D:\\mille-x' : join(homedir(), 'code', 'mille-x')
  return { research, code, oneDrive: od }
}

const inside = (child: string, parent: string): boolean => {
  const c = resolve(child).toLowerCase() + sep
  const p = resolve(parent).toLowerCase() + sep
  return c.startsWith(p)
}

export function checkRoots(research: string, code: string): RootsCheck {
  const errors: string[] = []
  const warnings: string[] = []
  if (!research.trim()) errors.push('Choose a research folder.')
  if (!code.trim()) errors.push('Choose a code folder.')
  if (errors.length) return { ok: false, errors, warnings }
  if (oneDriveDirs().some((d) => inside(code, d)))
    errors.push('The code folder is inside OneDrive. Code must stay local (OneDrive is slow and conflict-prone for git).')
  if (inside(code, research) || inside(research, code)) errors.push('The two folders must not be inside each other.')
  if (!oneDriveDirs().some((d) => inside(research, d)))
    warnings.push('The research folder is not in OneDrive, so it will not sync between computers.')
  return { ok: errors.length === 0, errors, warnings }
}

/** Creates the research-root skeleton (papers, web, inbox, projects) and the code root. Never deletes anything. */
/** Shorten a path for logs and display: the home folder becomes ~ */
export function tilde(p: string): string {
  const h = homedir()
  return p.toLowerCase().startsWith(h.toLowerCase()) ? '~' + p.slice(h.length) : p
}

/** First run: use the suggested folders without asking, so no personal paths need to be typed or shown. */
export function ensureDefaultRoots(): AppConfig {
  const c = readConfig()
  if (c.roots || c.skippedRoots) return c
  const s = suggestRoots()
  if (!checkRoots(s.research, s.code).ok) return c
  createRootFolders(s.research, s.code)
  return writeConfig({ ...c, roots: { researchRoot: s.research, codeRoot: s.code, configuredAt: new Date().toISOString() }, autoRoots: true })
}

export function createRootFolders(research: string, code: string): void {
  for (const d of ['papers', 'web', 'inbox', join('projects', '_archived')]) mkdirSync(join(research, d), { recursive: true })
  mkdirSync(code, { recursive: true })
}
