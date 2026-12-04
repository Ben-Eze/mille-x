// DV.6 · Messages from Claude Code: a drop folder that mille-X watches, so Claude (working in VS Code or a terminal)
// can say "feature implemented, ready to merge" and you see it here without keeping VS Code open.
//
// Protocol (scripts/notify.mjs writes it): one JSON file per message in <settings>/messages/:
//   { "id": "…", "at": "ISO time", "from": "Claude Code", "text": "…", "branch"?: "feat/…", "repo"?: "/path" }
// A message stays (and shows) until you dismiss it in mille-X; then the file moves to messages/seen/.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, watch } from 'node:fs'
import { join } from 'node:path'
import { BrowserWindow, Notification, app, ipcMain, shell } from 'electron'
import type { DevMessage } from '@shared/api'
import { log } from './logger'
import { quiet } from './quiet'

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

export function registerMessages(main: () => BrowserWindow | null): void {
  mkdirSync(join(dir(), 'seen'), { recursive: true })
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
    const f = join(dir(), `${id.replace(/[^\w.-]/g, '')}.json`)
    if (existsSync(f)) renameSync(f, join(dir(), 'seen', `${id.replace(/[^\w.-]/g, '')}.json`))
    changed()
    return true
  })
  // Open the repo the message came from in VS Code (it focuses the window already showing it)
  ipcMain.handle('messages:openVSCode', (_e, repo: string) => shell.openExternal(`vscode://file/${encodeURI(repo.replace(/\\/g, '/').replace(/^\/+/, ''))}`))
}
