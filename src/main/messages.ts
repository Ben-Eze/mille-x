// DV.6 · Messages from Claude Code: a drop folder that mille-X watches, so Claude (working in VS Code or a terminal)
// can say "feature implemented, ready to merge" and you see it here without keeping VS Code open.
//
// Protocol (scripts/notify.mjs writes it): one JSON file per message in <settings>/messages/:
//   { "id": "…", "at": "ISO time", "from": "Claude Code", "text": "…", "branch"?: "feat/…", "repo"?: "/path" }
// A message stays (and shows) until you dismiss it in mille-X; then the file moves to messages/seen/.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, watch, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BrowserWindow, Notification, app, ipcMain, shell } from 'electron'
import type { DevMessage } from '@shared/api'
import { log } from './logger'
import { quiet } from './quiet'
import { mergeAndBuild, restartIntoUpdate, stagedUpdate, swapArranged, swapOnExit } from './update'

const dir = (): string => join(app.getPath('userData'), 'messages')

function list(): DevMessage[] {
  if (!existsSync(dir())) return []
  const out: DevMessage[] = []
  for (const f of readdirSync(dir())) {
    if (!f.endsWith('.json')) continue
    try {
      const m = JSON.parse(readFileSync(join(dir(), f), 'utf8')) as DevMessage
      if (m && typeof m.text === 'string') out.push({ ...m, id: f.slice(0, -5) })
    } catch {
      // half-written: the watcher sees it again when it is complete
    }
  }
  return out.sort((a, b) => a.at.localeCompare(b.at))
}

const fileOf = (id: string): string => join(dir(), `${id.replace(/[^\w.-]/g, '')}.json`)
const read = (id: string): DevMessage | null => {
  try {
    return JSON.parse(readFileSync(fileOf(id), 'utf8')) as DevMessage
  } catch {
    return null
  }
}
/** Rewrite a message (atomically: the watcher never sees half of it). */
const write = (id: string, m: DevMessage): void => {
  writeFileSync(`${fileOf(id)}.tmp`, JSON.stringify(m, null, 2))
  renameSync(`${fileOf(id)}.tmp`, fileOf(id))
}
const toSeen = (id: string): void => {
  if (existsSync(fileOf(id))) renameSync(fileOf(id), join(dir(), 'seen', `${id.replace(/[^\w.-]/g, '')}.json`))
}

export function registerMessages(main: () => BrowserWindow | null): void {
  mkdirSync(join(dir(), 'seen'), { recursive: true })
  // An "Update ready" whose update has been put in (closing mille-X does that) has done its job
  if (!stagedUpdate()) for (const m of list()) if (m.action?.kind === 'restart') toSeen(m.id)
  // A message left saying it was merging (mille-X closed mid-way) can be tried again
  for (const m of list()) if (m.progress) write(m.id, { ...m, progress: undefined })
  const known = new Set(list().map((m) => m.id))
  const changed = (): void => {
    const all = list()
    BrowserWindow.getAllWindows().forEach((w) => w.webContents.send('messages:changed', all))
    for (const m of all) {
      if (known.has(m.id)) continue
      known.add(m.id)
      log('info', 'DV.6', `message from ${m.from || 'Claude Code'}: ${m.text}`)
      // Also a system notification when mille-X isn't the window in front (never in tests)
      const w = main()
      if (!quiet && Notification.isSupported() && !w?.isFocused()) {
        const n = new Notification({ title: m.from || 'Claude Code', body: m.text, silent: false })
        n.on('click', () => {
          if (w?.isMinimized()) w.restore()
          w?.show()
          w?.focus()
        })
        n.show()
      }
    }
  }
  let t: NodeJS.Timeout | null = null
  watch(dir(), () => {
    if (t) clearTimeout(t)
    t = setTimeout(changed, 150)
  })
  ipcMain.handle('messages:list', () => list())
  ipcMain.handle('messages:dismiss', (_e, id: string) => {
    toSeen(id)
    changed()
    return true
  })
  // DV.6 · a message's button: Merge & build (then an "Update ready" message comes from the build), or Restart
  ipcMain.handle('messages:run', async (_e, id: string) => {
    const m = read(id)
    const a = m?.action
    if (!m || !a) return false
    if (a.kind === 'restart') {
      toSeen(id)
      restartIntoUpdate()
      return true
    }
    write(id, { ...m, error: undefined, progress: 'Starting…' })
    const r = await mergeAndBuild(a.branch, a.repo, (progress) => {
      const cur = read(id)
      if (cur) write(id, { ...cur, progress })
    })
    if (r.ok) toSeen(id)
    else {
      const cur = read(id) ?? m
      write(id, { ...cur, progress: undefined, error: r.error })
      log('warn', 'DV.6', `merge & build ${a.branch}: ${r.error}`)
    }
    return r.ok
  })
  // Closing mille-X puts a waiting update in (Restart has already arranged it): the quit waits until the swap is on
  // its own, then goes ahead
  let swapTried = false
  app.on('will-quit', (e) => {
    if (swapTried || swapArranged() || !stagedUpdate()) return
    swapTried = true
    e.preventDefault()
    void swapOnExit(false).then(() => app.quit())
  })
  // Open the repo the message came from in VS Code (it focuses the window already showing it)
  ipcMain.handle('messages:openVSCode', (_e, repo: string) => shell.openExternal(`vscode://file/${encodeURI(repo.replace(/\\/g, '/').replace(/^\/+/, ''))}`))
}
